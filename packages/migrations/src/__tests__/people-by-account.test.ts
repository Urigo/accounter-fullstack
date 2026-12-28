import { createPool, sql, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import z from 'zod';
import peopleByAccount from '../actions/2026-12-24T15-30-00.people-by-account.js';
import { createConnectionString } from '../connection-string.js';
import { env } from '../environment.js';
import { assertLocalDatabase } from '../local-db-guard.js';
import { runMigrations } from '../pg-migrator.js';
import { MIGRATIONS } from '../run-pg-migrations.js';
import { dropRole, giveSchemaToRole, runMigrationAs } from './helpers/owner-role.js';

const PREVIOUS_MIGRATION = MIGRATIONS[MIGRATIONS.indexOf(peopleByAccount) - 1]!.name;

const TEST_DB_NAME = `accounter_migration_test_people_by_account_${Date.now()}`;
const OWNER_ROLE = `people_by_account_owner_${Date.now()}`;

const id = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;

// Synthetic fixtures only.
const ALICE = { accountId: id(1), auth0UserId: 'auth0|alice' };
/** A super-admin who belongs to no business, so nothing gave them an account yet. */
const BOB = 'auth0|bob';
/** Asked for a workspace, and has no account either. */
const CARL = 'google-oauth2|carl';

describe('people by account migration', () => {
  let rootPool: DatabasePool;
  let testPool: DatabasePool;

  beforeAll(async () => {
    assertLocalDatabase({ ...env.postgres }, 'the people by account migration suite');

    rootPool = await createPool(createConnectionString({ ...env.postgres, db: 'postgres' }), {
      statementTimeout: 5000,
    });
    await rootPool.query(sql.unsafe`CREATE DATABASE ${sql.identifier([TEST_DB_NAME])}`);
    testPool = await createPool(createConnectionString({ ...env.postgres, db: TEST_DB_NAME }), {
      statementTimeout: 60_000,
    });
    await runMigrations({ slonik: testPool, migrations: [...MIGRATIONS], runTo: PREVIOUS_MIGRATION });

    await testPool.query(sql.unsafe`
      INSERT INTO accounter_schema.user_accounts (id, auth0_user_id)
      VALUES (${ALICE.accountId}, ${ALICE.auth0UserId})
    `);
    await testPool.query(sql.unsafe`
      INSERT INTO accounter_schema.super_admins (auth0_user_id, note)
      VALUES (${ALICE.auth0UserId}, 'Alice'), (${BOB}, 'Bob')
    `);
    await testPool.query(sql.unsafe`
      INSERT INTO accounter_schema.workspace_requests
        (auth0_user_id, email, company_name, company_number, banks, updated_at)
      VALUES (${CARL}, 'carl@example.com', 'Carl Ltd', '1', 'Leumi', '2026-01-01')
    `);

    await giveSchemaToRole(testPool, OWNER_ROLE);
    await runMigrationAs(testPool, OWNER_ROLE, peopleByAccount);
  }, 180_000);

  afterAll(async () => {
    await testPool?.end();
    if (rootPool) {
      await rootPool.query(sql.unsafe`
        DROP DATABASE IF EXISTS ${sql.identifier([TEST_DB_NAME])} WITH (FORCE)
      `);
      await dropRole(rootPool, OWNER_ROLE);
      await rootPool.end();
    }
  });

  it('points every super-admin at an account', async () => {
    const rows = await testPool.any(
      sql.type(z.object({ auth0_user_id: z.string(), account: z.string(), is_alice: z.boolean() }))`
        SELECT sa.auth0_user_id, ua.auth0_user_id AS account, ua.id = ${ALICE.accountId} AS is_alice
        FROM accounter_schema.super_admins sa
        JOIN accounter_schema.user_accounts ua ON ua.id = sa.user_id
        ORDER BY sa.auth0_user_id
      `,
    );
    expect(rows).toEqual([
      { auth0_user_id: ALICE.auth0UserId, account: ALICE.auth0UserId, is_alice: true },
      { auth0_user_id: BOB, account: BOB, is_alice: false },
    ]);
  });

  it('points a workspace request at its requester, without touching when it was updated', async () => {
    const row = await testPool.one(
      sql.type(z.object({ account: z.string(), updated_at: z.string() }))`
        SELECT ua.auth0_user_id AS account, wr.updated_at::DATE::TEXT AS updated_at
        FROM accounter_schema.workspace_requests wr
        JOIN accounter_schema.user_accounts ua ON ua.id = wr.user_id
      `,
    );
    expect(row).toEqual({ account: CARL, updated_at: '2026-01-01' });
  });

  it('lets one person have one open request', async () => {
    await expect(
      testPool.query(sql.unsafe`
        INSERT INTO accounter_schema.workspace_requests
          (user_id, email, company_name, company_number, banks)
        SELECT id, 'carl@example.com', 'Carl Two Ltd', '2', 'Leumi'
        FROM accounter_schema.user_accounts
        WHERE auth0_user_id = ${CARL}
      `),
    ).rejects.toMatchObject({ constraint: 'workspace_requests_one_open_per_account' });
  });

  it('keeps super-admins read-only for the role the server connects as', async () => {
    const forced = await testPool.oneFirst(
      sql.type(z.object({ relforcerowsecurity: z.boolean() }))`
        SELECT relforcerowsecurity FROM pg_class
        WHERE oid = 'accounter_schema.super_admins'::REGCLASS
      `,
    );
    expect(forced).toBe(true);

    await expect(
      testPool.transaction(async connection => {
        await connection.query(sql.unsafe`SET LOCAL ROLE ${sql.identifier([OWNER_ROLE])}`);
        await connection.query(sql.unsafe`
          INSERT INTO accounter_schema.super_admins (user_id) VALUES (${ALICE.accountId})
        `);
      }),
    ).rejects.toThrow();
  });

  it('keeps what someone did in a business after they leave it', async () => {
    const [business, member] = [id(60), id(61)];
    await testPool.transaction(async connection => {
      // Skips the parents of a business, which play no part here.
      await connection.query(sql.unsafe`SET LOCAL session_replication_role = replica`);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.businesses_admin (id, owner_id) VALUES (${business}, ${business})
      `);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.user_accounts (id, email) VALUES (${member}, 'erin@example.com')
      `);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.business_users (user_id, business_id, role_id)
        VALUES (${member}, ${business}, 'accountant')
      `);
    });
    await testPool.query(sql.unsafe`
      INSERT INTO accounter_schema.audit_logs (user_id, business_id, action)
      VALUES (${member}, ${business}, 'LEDGER_LOCKED')
    `);

    await testPool.query(sql.unsafe`
      DELETE FROM accounter_schema.business_users WHERE user_id = ${member}
    `);

    const entry = await testPool.one(
      sql.type(z.object({ user_id: z.string().nullable(), business_id: z.string().nullable() }))`
        SELECT user_id, business_id FROM accounter_schema.audit_logs WHERE action = 'LEDGER_LOCKED'
      `,
    );
    expect(entry).toEqual({ user_id: member, business_id: business });
  });

  it('knows which accounts nobody has signed in to', async () => {
    const placeholders = await testPool.transaction(async connection => {
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.user_accounts (id, email, auth0_user_id, opened_at)
        VALUES
          (${id(50)}, NULL, NULL, NULL),
          (${id(51)}, 'dana@example.com', NULL, NULL),
          (${id(52)}, NULL, 'auth0|noa', NULL),
          -- With a login whose address may not be theirs any more
          (${id(53)}, NULL, NULL, NOW())
      `);
      return connection.anyFirst(
        sql.type(z.object({ id: z.string() }))`
          SELECT id FROM accounter_schema.user_accounts WHERE is_placeholder
        `,
      );
    });
    expect(placeholders).toEqual([id(50)]);
  });
});
