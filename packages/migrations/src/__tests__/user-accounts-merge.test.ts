import { createPool, sql, type DatabasePool, type DatabaseTransactionConnection } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import z from 'zod';
import userAccountsMerge from '../actions/2026-12-24T14-00-00.user-accounts-merge-split-identities.js';
import { createConnectionString } from '../connection-string.js';
import { env } from '../environment.js';
import { assertLocalDatabase } from '../local-db-guard.js';
import { runMigrations } from '../pg-migrator.js';
import { MIGRATIONS } from '../run-pg-migrations.js';
import { dropRole, giveSchemaToRole, runMigrationAs } from './helpers/owner-role.js';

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
/** Alice's second and third ids, each minted by an invitation accepted without a session. */
const A2 = id(12);
const A3 = id(13);
const BOB_ID = id(21);
/** A pending invitation's placeholder: no Auth0 identity yet. */
const PLACEHOLDER = id(31);

/** What a request with an API key is logged as acting for. */
const API_KEY = `api-key:${id(91)}`;

/** The details of an `ADMIN_CONTEXT_UPDATED` audit entry. */
const settingsChangedBy = (actor: string | null) =>
  JSON.stringify({
    actor,
    authType: 'jwt',
    mutation: 'updateAdminContext',
    changes: { fine_tax_category_id: { from: id(92), to: id(93) } },
  });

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

/** A role that owns the schema and everything in it, and is no superuser. */
const OWNER_ROLE = `migration_owner_${Date.now()}`;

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
          (${A3}, ${ALICE}, ${B2}, 'employee', '2026-03-10', '2026-03-11'),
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
        INSERT INTO accounter_schema.audit_logs
          (user_id, business_id, action, entity, entity_id, details)
        SELECT ${A2}, ${B2}, 'FINANCIAL_STATEMENTS_FINAL_REPLACED', 'FinancialStatements',
          'year-' || year,
          jsonb_build_object('year', year, 'replaced',
            jsonb_build_object('finalizedBy', finalized_by, 'reason', 'A late invoice'))
        FROM (VALUES (2023, NULL), (2024, ${BOB_ID}), (2025, ${A2})) AS before (year, finalized_by)
      `);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.audit_logs (business_id, action, entity, entity_id, details)
        VALUES
          (${B1}, 'ADMIN_CONTEXT_UPDATED', 'AdminContext', '1', ${settingsChangedBy(A2)}::JSONB),
          (${B1}, 'ADMIN_CONTEXT_UPDATED', 'AdminContext', '2', ${settingsChangedBy(BOB_ID)}::JSONB),
          (${B1}, 'ADMIN_CONTEXT_UPDATED', 'AdminContext', '3', ${settingsChangedBy(API_KEY)}::JSONB),
          (${B1}, 'ADMIN_CONTEXT_UPDATED', 'AdminContext', '4', ${settingsChangedBy(null)}::JSONB),
          (${B1}, 'SEVERAL_PEOPLE', NULL, NULL,
            ${JSON.stringify({ people: [A3, BOB_ID, A2], [A2]: `Asked by ${A3}` })}::JSONB)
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

      // Records of the tables added since the split was fixed. A real charge, for the same reason as
      // the template above.
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.charges (id, owner_id) VALUES (${id(71)}, ${B2})
      `);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.discussions
          (id, owner_id, charge_id, kind, started_by, resolved_at, resolved_by, resolved_by_name, updated_at)
        VALUES (${id(61)}, ${B2}, ${id(71)}, 'issue', ${A2}, '2026-05-01', ${A2}, 'Alice', '2026-05-01')
      `);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.discussion_messages
          (id, owner_id, discussion_id, author_id, author_name, content, mentions)
        VALUES (${id(62)}, ${B2}, ${id(61)}, ${A2}, 'Alice', 'See this',
          ARRAY[${BOB_ID}, ${A2}, ${A1}]::UUID[])
      `);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.saved_report_views (id, owner_id, user_id, report, name, settings)
        VALUES
          (${id(63)}, ${B1}, ${A1}, 'BALANCE', 'Quarter', '{}'),
          (${id(64)}, ${B1}, ${A2}, 'BALANCE', 'quarter', '{}'),
          (${id(65)}, ${B2}, ${A2}, 'BALANCE', 'Quarter', '{}')
      `);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.employees (business_id, owner_id, start_work_date, user_id)
        VALUES
          (${id(81)}, ${B1}, '2026-01-01', ${A2}),
          (${id(82)}, ${B1}, '2026-01-01', ${A1}),
          (${id(83)}, ${B2}, '2026-01-01', ${A2})
      `);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.workspace_requests
          (id, auth0_user_id, email, company_name, company_number, banks, status, decided_at,
           decided_by_user_id)
        VALUES (${id(66)}, 'auth0|dan', 'dan@example.com', 'Dan Ltd', '1', 'Leumi', 'DECLINED',
          '2026-05-01', ${A2})
      `);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.financial_statements
          (owner_id, year, settings, finalized_at, finalized_by, updated_at)
        VALUES
          (${B1}, 2025, '{}', NULL, NULL, '2026-05-01'),
          (${B2}, 2024, '{}', '2026-04-01', ${BOB_ID}, '2026-05-01'),
          (${B2}, 2025, '{}', '2026-05-01', ${A2}, '2026-05-01')
      `);
      // A real business, for the same reason as the template above: the last copy names a merged id
      // twice, so the migration updates it twice.
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.businesses (id, owner_id) VALUES (${B2}, ${B2})
      `);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.financial_statements_replaced_finals
          (owner_id, year, final_model, finalized_at, finalized_by, replaced_at, replaced_by)
        VALUES
          (${B2}, 2023, '{}', NULL, NULL, '2026-05-01', ${A2}),
          (${B2}, 2024, '{}', '2026-04-01', ${A2}, '2026-05-01', ${BOB_ID}),
          (${B2}, 2025, '{}', '2026-04-01', ${A2}, '2026-05-01', ${A2})
      `);
    });

    // As production runs them: a role that owns the tables but is no superuser, so forced row-level
    // security applies to it and hides the rows of every table the migration forgets to open.
    await giveSchemaToRole(testPool, OWNER_ROLE);
    await runMigrationAs(testPool, OWNER_ROLE, userAccountsMerge);
  }, 180_000);

  afterAll(async () => {
    if (testPool) {
      await testPool.end();
    }
    if (rootPool) {
      await dropTestDatabase(rootPool, TEST_DB_NAME);
      await dropRole(rootPool, OWNER_ROLE);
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
        sql.type(z.object({ action: z.string(), user_id: z.string(), entity_id: z.string().nullable() }))`
        SELECT action, user_id, entity_id
        FROM accounter_schema.audit_logs
        WHERE user_id IS NOT NULL
        ORDER BY action, entity_id
      `,
      ),
    );
    expect(auditLogs).toEqual([
      { action: 'API_KEY_CREATED', user_id: A1, entity_id: 'key-1' },
      { action: 'BUSINESS_USER_REMOVED', user_id: BOB_ID, entity_id: A1 },
      { action: 'FINANCIAL_STATEMENTS_FINAL_REPLACED', user_id: A1, entity_id: 'year-2023' },
      { action: 'FINANCIAL_STATEMENTS_FINAL_REPLACED', user_id: A1, entity_id: 'year-2024' },
      { action: 'FINANCIAL_STATEMENTS_FINAL_REPLACED', user_id: A1, entity_id: 'year-2025' },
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

  it('repoints discussions, keeping when they were last updated', async () => {
    const discussion = await testPool.one(
      sql.type(
        z.object({ started_by: z.string(), resolved_by: z.string(), untouched: z.boolean() }),
      )`
        SELECT started_by, resolved_by, updated_at = '2026-05-01' AS untouched
        FROM accounter_schema.discussions
      `,
    );
    expect(discussion).toEqual({ started_by: A1, resolved_by: A1, untouched: true });

    const message = await testPool.one(
      sql.type(z.object({ author_id: z.string(), mentions: z.array(z.string()) }))`
        SELECT author_id, mentions::TEXT[] AS mentions FROM accounter_schema.discussion_messages
      `,
    );
    // Alice was mentioned under both ids: once is enough.
    expect(message).toEqual({ author_id: A1, mentions: [BOB_ID, A1] });
  });

  it('keeps both saved views when two ids of one person used the same name', async () => {
    const views = await testPool.any(
      sql.type(z.object({ id: z.string(), user_id: z.string(), name: z.string() }))`
        SELECT id, user_id, name FROM accounter_schema.saved_report_views ORDER BY id
      `,
    );
    expect(views).toEqual([
      { id: id(63), user_id: A1, name: 'Quarter' },
      { id: id(64), user_id: A1, name: 'quarter (00000064)' },
      { id: id(65), user_id: A1, name: 'Quarter' },
    ]);
  });

  it('keeps employees linked to their user, one per business', async () => {
    const employees = await testPool.any(
      sql.type(z.object({ business_id: z.string(), user_id: z.string().nullable() }))`
        SELECT business_id, user_id FROM accounter_schema.employees ORDER BY business_id
      `,
    );
    expect(employees).toEqual([
      { business_id: id(81), user_id: null },
      { business_id: id(82), user_id: A1 },
      { business_id: id(83), user_id: A1 },
    ]);
  });

  it('repoints who decided a workspace request', async () => {
    const decidedBy = await testPool.oneFirst(
      sql.type(z.object({ decided_by_user_id: z.string() }))`
        SELECT decided_by_user_id FROM accounter_schema.workspace_requests
      `,
    );
    expect(decidedBy).toBe(A1);
  });

  it('repoints who finalized financial statements, keeping when they were last updated', async () => {
    const statements = await testPool.any(
      sql.type(
        z.object({
          owner_id: z.string(),
          year: z.number(),
          finalized_by: z.string().nullable(),
          untouched: z.boolean(),
        }),
      )`
        SELECT owner_id, year, finalized_by, updated_at = '2026-05-01' AS untouched
        FROM accounter_schema.financial_statements
        ORDER BY owner_id, year
      `,
    );
    expect(statements).toEqual([
      { owner_id: B1, year: 2025, finalized_by: null, untouched: true },
      { owner_id: B2, year: 2024, finalized_by: BOB_ID, untouched: true },
      { owner_id: B2, year: 2025, finalized_by: A1, untouched: true },
    ]);
  });

  it('repoints who had finalized a copy that was replaced, and who replaced it', async () => {
    const replaced = await withoutRls(connection =>
      connection.any(
        sql.type(
          z.object({
            year: z.number(),
            finalized_by: z.string().nullable(),
            replaced_by: z.string(),
          }),
        )`
          SELECT year, finalized_by, replaced_by
          FROM accounter_schema.financial_statements_replaced_finals
          ORDER BY year
        `,
      ),
    );
    expect(replaced).toEqual([
      { year: 2023, finalized_by: null, replaced_by: A1 },
      { year: 2024, finalized_by: A1, replaced_by: BOB_ID },
      { year: 2025, finalized_by: A1, replaced_by: A1 },
    ]);
  });

  it('repoints who had finalized a year that was finalized again, and nothing else of the entry', async () => {
    const details = await withoutRls(connection =>
      connection.anyFirst(
        sql.type(z.object({ details: z.string() }))`
          SELECT details::TEXT AS details
          FROM accounter_schema.audit_logs
          WHERE action = 'FINANCIAL_STATEMENTS_FINAL_REPLACED'
          ORDER BY entity_id
        `,
      ),
    );
    const replaced = (finalizedBy: string | null) => ({ finalizedBy, reason: 'A late invoice' });
    expect(details.map(entry => JSON.parse(entry))).toEqual([
      { year: 2023, replaced: replaced(null) },
      { year: 2024, replaced: replaced(BOB_ID) },
      { year: 2025, replaced: replaced(A1) },
    ]);
  });

  it('repoints whoever the details of an audit entry name, and nothing else of the entry', async () => {
    const details = await withoutRls(connection =>
      connection.anyFirst(
        sql.type(z.object({ details: z.string() }))`
          SELECT details::TEXT AS details
          FROM accounter_schema.audit_logs
          WHERE action IN ('ADMIN_CONTEXT_UPDATED', 'SEVERAL_PEOPLE')
          ORDER BY action, entity_id
        `,
      ),
    );
    expect(details.map(entry => JSON.parse(entry))).toEqual([
      ...[A1, BOB_ID, API_KEY, null].map(actor => JSON.parse(settingsChangedBy(actor))),
      { people: [A1, BOB_ID, A1], [A1]: `Asked by ${A1}` },
    ]);
  });

  it('knows every column that names a user', async () => {
    const columns = await testPool.anyFirst(
      sql.type(z.object({ column: z.string() }))`
        SELECT c.relname || '.' || a.attname AS column
        FROM pg_attribute a
        JOIN pg_class c ON c.oid = a.attrelid
        WHERE c.relnamespace = 'accounter_schema'::REGNAMESPACE
          AND c.relkind = 'r'
          AND a.attnum > 0
          AND NOT a.attisdropped
          AND a.atttypid IN ('uuid'::REGTYPE, 'uuid[]'::REGTYPE)
          AND a.attname ~ '(_by|user_id|author_id|mentions)$'
        ORDER BY 1
      `,
    );
    const source = String(userAccountsMerge.run);
    const missing = columns.filter(column => {
      const [table, name] = column.split('.') as [string, string];
      return !(
        source.includes(`('${table}', '${name}')`) ||
        new RegExp(`UPDATE accounter_schema\\.${table} \\w+\\s+SET ${name} =`).test(source) ||
        // Rewritten row by row, with the membership.
        column === 'business_users.user_id'
      );
    });
    expect(missing).toEqual([]);
  });

  it('leaves row level security as it was on every table', async () => {
    const open = await testPool.anyFirst(
      sql.type(z.object({ relname: z.string() }))`
        SELECT relname
        FROM pg_class
        WHERE relnamespace = 'accounter_schema'::regnamespace
          AND relkind = 'r'
          AND relrowsecurity
          AND NOT relforcerowsecurity
      `,
    );
    expect(open).toEqual([]);

    const disabledTriggers = await testPool.anyFirst(
      sql.type(z.object({ tgname: z.string() }))`
        SELECT tgname FROM pg_trigger WHERE NOT tgisinternal AND tgenabled = 'D'
      `,
    );
    expect(disabledTriggers).toEqual([]);
  });

  it('rejects a second local id for an Auth0 identity', async () => {
    await expect(
      testPool.query(sql.unsafe`
        INSERT INTO accounter_schema.user_accounts (auth0_user_id) VALUES (${ALICE})
      `),
    ).rejects.toMatchObject({ constraint: 'user_accounts_auth0_user_id_key' });
  });

  it('requires an account for every membership', async () => {
    const definition = await testPool.oneFirst(
      sql.type(z.object({ definition: z.string() }))`
        SELECT pg_get_constraintdef(oid) AS definition
        FROM pg_constraint
        WHERE conname = 'business_users_user_account_fkey'
      `,
    );
    expect(definition).toContain('REFERENCES accounter_schema.user_accounts(id)');
  });

  describe('memberships written by the server that runs during the deploy', () => {
    const accountOf = (userId: string) =>
      testPool.maybeOneFirst(
        sql.type(z.object({ auth0_user_id: z.string().nullable() }))`
          SELECT auth0_user_id FROM accounter_schema.user_accounts WHERE id = ${userId}
        `,
      );
    const removeMember = async (userId: string) => {
      await testPool.query(sql.unsafe`
        DELETE FROM accounter_schema.business_users WHERE user_id = ${userId}
      `);
      await testPool.query(sql.unsafe`
        DELETE FROM accounter_schema.user_accounts WHERE id = ${userId}
      `);
    };

    it('get an account, linked when the invitation is accepted', async () => {
      const invited = id(91);
      await testPool.query(sql.unsafe`
        INSERT INTO accounter_schema.business_users (user_id, business_id, role_id)
        VALUES (${invited}, ${B1}, 'employee')
      `);
      expect(await accountOf(invited)).toBeNull();

      await testPool.query(sql.unsafe`
        UPDATE accounter_schema.business_users SET auth0_user_id = 'auth0|erin'
        WHERE user_id = ${invited}
      `);
      expect(await accountOf(invited)).toBe('auth0|erin');
      await removeMember(invited);
    });

    it('never take over the Auth0 identity of another account', async () => {
      const second = id(92);
      await testPool.query(sql.unsafe`
        INSERT INTO accounter_schema.business_users (user_id, auth0_user_id, business_id, role_id)
        VALUES (${second}, ${ALICE}, ${B2}, 'employee')
      `);
      expect(await accountOf(second)).toBeNull();
      expect(await accountOf(A1)).toBe(ALICE);
      await removeMember(second);
    });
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
    });
    // Leave the fixture as it was for the other tests.
    await testPool.query(sql.unsafe`
      UPDATE accounter_schema.user_accounts SET id = ${A1} WHERE id = ${newId}
    `);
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
