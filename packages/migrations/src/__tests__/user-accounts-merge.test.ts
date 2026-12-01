import { createPool, sql, type DatabasePool, type DatabaseTransactionConnection } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import z from 'zod';
import userAccountsMerge from '../actions/2026-12-01T12-00-00.user-accounts-merge-split-identities.js';
import { createConnectionString } from '../connection-string.js';
import { env } from '../environment.js';
import { assertLocalDatabase } from '../local-db-guard.js';
import { runMigrations } from '../pg-migrator.js';
import { MIGRATIONS } from '../run-pg-migrations.js';

/** The migration before the one under test: split identities are seeded into the schema it leaves. */
const PREVIOUS_MIGRATION = MIGRATIONS[MIGRATIONS.indexOf(userAccountsMerge) - 1]!.name;

const id = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;

// Synthetic fixtures only.
const B1 = id(1);
const B2 = id(2);
const ALICE = 'auth0|alice';
const BOB = 'auth0|bob';
/** Alice's first id: her earliest membership, so the one the others merge into. */
const A1 = id(11);
/** Alice's second id, minted by an invitation accepted without a session. */
const A2 = id(12);
const BOB_ID = id(21);
/** A pending invitation's placeholder: no Auth0 identity yet. */
const PLACEHOLDER = id(31);

async function createTestDatabase(rootPool: DatabasePool, name: string) {
  await rootPool.query(sql.unsafe`CREATE DATABASE ${sql.identifier([name])}`);
  return createPool(createConnectionString({ ...env.postgres, db: name }), {
    statementTimeout: 60_000,
  });
}

async function dropTestDatabase(rootPool: DatabasePool, name: string) {
  try {
    await rootPool.query(sql.unsafe`
      SELECT pg_terminate_backend(pg_stat_activity.pid)
      FROM pg_stat_activity
      WHERE pg_stat_activity.datname = ${name}
        AND pid <> pg_backend_pid();
    `);
    await rootPool.query(sql.unsafe`DROP DATABASE IF EXISTS ${sql.identifier([name])}`);
  } catch (e) {
    console.error('Failed to cleanup test database', e);
  }
}

describe('user accounts: merge split identities migration', () => {
  const TEST_DB_NAME = `accounter_migration_test_user_accounts_${Date.now()}`;
  let rootPool: DatabasePool;
  let testPool: DatabasePool;

  beforeAll(async () => {
    assertLocalDatabase({ ...env.postgres }, 'the user accounts merge migration suite');

    rootPool = await createPool(createConnectionString({ ...env.postgres, db: 'postgres' }), {
      statementTimeout: 5000,
    });
    testPool = await createTestDatabase(rootPool, TEST_DB_NAME);

    await runMigrations({ slonik: testPool, migrations: [...MIGRATIONS], runTo: PREVIOUS_MIGRATION });

    await testPool.transaction(async connection => {
      // Skip the business / template FKs (no fixtures needed for them) and RLS.
      await connection.query(sql.unsafe`SET LOCAL session_replication_role = replica`);
      await connection.query(sql.unsafe`SET LOCAL row_security = off`);

      // The migration re-inserts memberships, which checks their business exists. The businesses'
      // own parents (financial entity, business) are not checked again, so replica mode covers them.
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.businesses_admin (id, owner_id)
        VALUES (${B1}, ${B1}), (${B2}, ${B2})
      `);

      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.business_users
          (user_id, auth0_user_id, business_id, role_id, created_at, updated_at)
        VALUES
          (${A1}, ${ALICE}, ${B1}, 'employee', '2026-01-01', '2026-01-05'),
          (${A2}, ${ALICE}, ${B1}, 'business_owner', '2026-02-01', '2026-02-05'),
          (${A2}, ${ALICE}, ${B2}, 'accountant', '2026-02-01', '2026-06-01'),
          (${BOB_ID}, ${BOB}, ${B1}, 'business_owner', '2026-01-10', '2026-01-11'),
          (${BOB_ID}, ${BOB}, ${B2}, 'business_owner', '2026-01-12', '2026-01-13'),
          (${PLACEHOLDER}, NULL, ${B1}, 'employee', '2026-03-01', '2026-03-01')
      `);

      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.invitations
          (user_id, business_id, email, role_id, token_hash, expires_at,
           invited_by_user_id, invited_by_business_id)
        VALUES
          (${A2}, ${B2}, 'alice@example.com', 'accountant', 'hash-1', '2026-03-01', ${BOB_ID}, ${B2}),
          (${PLACEHOLDER}, ${B1}, 'carol@example.com', 'employee', 'hash-2', '2027-03-01', ${A2}, ${B1})
      `);

      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.audit_logs (user_id, business_id, action, entity, entity_id)
        VALUES
          (${A2}, ${B2}, 'API_KEY_CREATED', 'ApiKey', 'key-1'),
          (${A2}, NULL, 'LOGIN', NULL, NULL),
          (${BOB_ID}, ${B1}, 'BUSINESS_USER_REMOVED', 'BusinessUser', ${A2})
      `);

      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.user_permission_overrides
          (user_id, business_id, permission_id, grant_type)
        VALUES
          (${A1}, ${B1}, 'manage:users', 'revoke'),
          (${A2}, ${B1}, 'manage:users', 'grant'),
          (${A2}, ${B2}, 'view:payroll', 'grant')
      `);

      // A real template row: the migration updates a snapshot twice in one transaction, and the
      // second update re-checks the template FK that replica mode skipped at insert time.
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.dynamic_report_templates (owner_id, name, template)
        VALUES (${B2}, 't', '[]')
      `);

      const approvals = JSON.stringify({
        e1: { status: 'APPROVED', setBy: A2, setAt: '2026-05-01T00:00:00Z', system: false },
        e2: { status: 'APPROVED', setBy: BOB_ID, setAt: '2026-05-01T00:00:00Z', system: false },
        e3: { status: 'PENDING', setBy: null, setAt: '2026-05-02T00:00:00Z', system: true },
      });
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.dynamic_report_template_snapshots
          (id, owner_id, template_name, from_date, to_date, scope_owner_id, tree, leaf_values,
           leaf_approvals, created_by)
        VALUES
          (${id(41)}, ${B2}, 't', '2026-01-01', '2026-12-31', ${B2}, '{}', '{}', ${approvals}::JSONB, ${A2}),
          (${id(42)}, ${B2}, 't', '2026-01-01', '2026-12-31', ${B2}, '{}', '{}', to_jsonb(${approvals}::TEXT), ${BOB_ID})
      `);

      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.dynamic_report_threads
          (id, owner_id, template_name, node_id, node_kind, node_label, resolved_by)
        VALUES (${id(51)}, ${B2}, 't', 'n1', 'leaf', 'Leaf', ${A2})
      `);

      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.dynamic_report_comments
          (owner_id, thread_id, author_id, content, from_date, to_date, scope_owner_id)
        VALUES (${B2}, ${id(51)}, ${A2}, 'Looks right', '2026-01-01', '2026-12-31', ${B2})
      `);
    });

    await runMigrations({ slonik: testPool, migrations: [...MIGRATIONS] });
  }, 180_000);

  afterAll(async () => {
    if (testPool) {
      await testPool.end();
    }
    if (rootPool) {
      await dropTestDatabase(rootPool, TEST_DB_NAME);
      await rootPool.end();
    }
  });

  /** Reads with RLS off: the dynamic report tables FORCE it and there is no tenant session here. */
  function withoutRls<T>(read: (connection: DatabaseTransactionConnection) => Promise<T>) {
    return testPool.transaction(async connection => {
      await connection.query(sql.unsafe`SET LOCAL row_security = off`);
      return read(connection);
    });
  }

  it('gives every Auth0 identity one local id, its earliest', async () => {
    const accounts = await withoutRls(connection =>
      connection.any(
        sql.type(z.object({ id: z.string(), auth0_user_id: z.string().nullable() }))`SELECT id, auth0_user_id FROM accounter_schema.user_accounts ORDER BY id`,
      ),
    );
    expect(accounts).toEqual([
      { id: A1, auth0_user_id: ALICE },
      { id: BOB_ID, auth0_user_id: BOB },
      { id: PLACEHOLDER, auth0_user_id: null },
    ]);
  });

  it('collapses same-business duplicates into the more privileged role, keeping timestamps', async () => {
    const memberships = await withoutRls(connection =>
      connection.any(
        sql.type(z.object({
        user_id: z.string(),
        business_id: z.string(),
        role_id: z.string(),
        created_at: z.number(),
        updated_at: z.number(),
      }))`
        SELECT user_id, business_id, role_id, created_at, updated_at
        FROM accounter_schema.business_users
        ORDER BY user_id, business_id
      `,
      ),
    );
    expect(memberships).toEqual([
      {
        user_id: A1,
        business_id: B1,
        role_id: 'business_owner',
        created_at: Date.parse('2026-01-01T00:00:00Z'),
        updated_at: Date.parse('2026-02-05T00:00:00Z'),
      },
      {
        user_id: A1,
        business_id: B2,
        role_id: 'accountant',
        created_at: Date.parse('2026-02-01T00:00:00Z'),
        updated_at: Date.parse('2026-06-01T00:00:00Z'),
      },
      {
        user_id: BOB_ID,
        business_id: B1,
        role_id: 'business_owner',
        created_at: Date.parse('2026-01-10T00:00:00Z'),
        updated_at: Date.parse('2026-01-11T00:00:00Z'),
      },
      {
        user_id: BOB_ID,
        business_id: B2,
        role_id: 'business_owner',
        created_at: Date.parse('2026-01-12T00:00:00Z'),
        updated_at: Date.parse('2026-01-13T00:00:00Z'),
      },
      {
        user_id: PLACEHOLDER,
        business_id: B1,
        role_id: 'employee',
        created_at: Date.parse('2026-03-01T00:00:00Z'),
        updated_at: Date.parse('2026-03-01T00:00:00Z'),
      },
    ]);
  });

  it('repoints invitations, audit logs and permission overrides', async () => {
    const invitations = await withoutRls(connection =>
      connection.any(
        sql.type(z.object({ token_hash: z.string(), user_id: z.string(), invited_by_user_id: z.string() }))`
        SELECT token_hash, user_id, invited_by_user_id
        FROM accounter_schema.invitations
        ORDER BY token_hash
      `,
      ),
    );
    expect(invitations).toEqual([
      { token_hash: 'hash-1', user_id: A1, invited_by_user_id: BOB_ID },
      { token_hash: 'hash-2', user_id: PLACEHOLDER, invited_by_user_id: A1 },
    ]);

    const auditLogs = await withoutRls(connection =>
      connection.any(
        sql.type(z.object({ action: z.string(), user_id: z.string(), entity_id: z.string().nullable() }))`SELECT action, user_id, entity_id FROM accounter_schema.audit_logs ORDER BY action`,
      ),
    );
    expect(auditLogs).toEqual([
      { action: 'API_KEY_CREATED', user_id: A1, entity_id: 'key-1' },
      { action: 'BUSINESS_USER_REMOVED', user_id: BOB_ID, entity_id: A1 },
      { action: 'LOGIN', user_id: A1, entity_id: null },
    ]);

    const overrides = await withoutRls(connection =>
      connection.any(
        sql.type(z.object({
        user_id: z.string(),
        business_id: z.string(),
        permission_id: z.string(),
        grant_type: z.string(),
      }))`
        SELECT user_id, business_id, permission_id, grant_type
        FROM accounter_schema.user_permission_overrides
        ORDER BY business_id, permission_id
      `,
      ),
    );
    // The canonical id's override wins a collision.
    expect(overrides).toEqual([
      { user_id: A1, business_id: B1, permission_id: 'manage:users', grant_type: 'revoke' },
      { user_id: A1, business_id: B2, permission_id: 'view:payroll', grant_type: 'grant' },
    ]);
  });

  it('repoints dynamic report authors, resolvers and approval stamps', async () => {
    const snapshots = await withoutRls(connection =>
      connection.any(
        sql.type(z.object({ id: z.string(), created_by: z.string(), leaf_approvals: z.unknown() }))`
        SELECT id, created_by, leaf_approvals
        FROM accounter_schema.dynamic_report_template_snapshots
        ORDER BY id
      `,
      ),
    );
    const expectedApprovals = {
      e1: { status: 'APPROVED', setBy: A1, setAt: '2026-05-01T00:00:00Z', system: false },
      e2: { status: 'APPROVED', setBy: BOB_ID, setAt: '2026-05-01T00:00:00Z', system: false },
      e3: { status: 'PENDING', setBy: null, setAt: '2026-05-02T00:00:00Z', system: true },
    };
    expect(snapshots).toEqual([
      { id: id(41), created_by: A1, leaf_approvals: expectedApprovals },
      // Stored as a JSON string before; rewritten as the object.
      { id: id(42), created_by: BOB_ID, leaf_approvals: expectedApprovals },
    ]);

    const threads = await withoutRls(connection =>
      connection.any(
        sql.type(z.object({ resolved_by: z.string() }))`SELECT resolved_by FROM accounter_schema.dynamic_report_threads`,
      ),
    );
    expect(threads).toEqual([{ resolved_by: A1 }]);

    const comments = await withoutRls(connection =>
      connection.any(
        sql.type(z.object({ author_id: z.string() }))`SELECT author_id FROM accounter_schema.dynamic_report_comments`,
      ),
    );
    expect(comments).toEqual([{ author_id: A1 }]);
  });

  it('keeps row level security forced on the dynamic report tables', async () => {
    const tables = await withoutRls(connection =>
      connection.any(
        sql.type(z.object({ relname: z.string(), relforcerowsecurity: z.boolean() }))`
        SELECT relname, relforcerowsecurity
        FROM pg_class
        WHERE relnamespace = 'accounter_schema'::regnamespace
          AND relname IN (
            'dynamic_report_template_snapshots', 'dynamic_report_threads', 'dynamic_report_comments'
          )
        ORDER BY relname
      `,
      ),
    );
    expect(tables.every(table => table.relforcerowsecurity)).toBe(true);
    expect(tables).toHaveLength(3);
  });

  it('rejects a second local id for an Auth0 identity', async () => {
    await expect(
      testPool.query(sql.unsafe`
        INSERT INTO accounter_schema.user_accounts (auth0_user_id) VALUES (${ALICE})
      `),
    ).rejects.toMatchObject({ constraint: 'user_accounts_auth0_user_id_key' });
  });

  it('rejects a membership without an account', async () => {
    await expect(
      testPool.query(sql.unsafe`
        INSERT INTO accounter_schema.business_users (user_id, business_id, role_id)
        VALUES (${id(99)}, ${B1}, 'employee')
      `),
    ).rejects.toMatchObject({ constraint: 'business_users_user_account_fkey' });
  });

  it('cascades an account id change to memberships and their references', async () => {
    const newId = id(77);
    await testPool.transaction(async connection => {
      await connection.query(sql.unsafe`
        UPDATE accounter_schema.user_accounts SET id = ${newId} WHERE id = ${A1}
      `);
      const invitation = await connection.oneFirst(
        sql.type(z.object({ user_id: z.string() }))`
          SELECT user_id FROM accounter_schema.invitations WHERE token_hash = 'hash-1'
        `,
      );
      expect(invitation).toBe(newId);
      // Leave the fixture as it was for the other tests.
      await connection.query(sql.unsafe`
        UPDATE accounter_schema.user_accounts SET id = ${A1} WHERE id = ${newId}
      `);
    });
  });
});

describe('user accounts: merge split identities migration, ambiguous identity', () => {
  const TEST_DB_NAME = `accounter_migration_test_user_accounts_ambiguous_${Date.now()}`;
  let rootPool: DatabasePool;
  let testPool: DatabasePool;

  beforeAll(async () => {
    assertLocalDatabase({ ...env.postgres }, 'the user accounts merge migration suite');

    rootPool = await createPool(createConnectionString({ ...env.postgres, db: 'postgres' }), {
      statementTimeout: 5000,
    });
    testPool = await createTestDatabase(rootPool, TEST_DB_NAME);

    await runMigrations({ slonik: testPool, migrations: [...MIGRATIONS], runTo: PREVIOUS_MIGRATION });

    await testPool.transaction(async connection => {
      await connection.query(sql.unsafe`SET LOCAL session_replication_role = replica`);
      // One local id, two Auth0 identities: which person it is cannot be decided automatically.
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.business_users (user_id, auth0_user_id, business_id, role_id)
        VALUES
          (${A1}, ${ALICE}, ${B1}, 'business_owner'),
          (${A1}, ${BOB}, ${B2}, 'business_owner')
      `);
    });
  }, 180_000);

  afterAll(async () => {
    if (testPool) {
      await testPool.end();
    }
    if (rootPool) {
      await dropTestDatabase(rootPool, TEST_DB_NAME);
      await rootPool.end();
    }
  });

  it('refuses to run, and leaves nothing behind', async () => {
    await expect(runMigrations({ slonik: testPool, migrations: [...MIGRATIONS] })).rejects.toThrow(
      /linked to more than one Auth0 identity/,
    );

    const leftovers = await testPool.any(
      sql.type(z.object({ table_name: z.string() }))`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'accounter_schema' AND table_name = 'user_accounts'
      `,
    );
    expect(leftovers).toEqual([]);
  });
});
