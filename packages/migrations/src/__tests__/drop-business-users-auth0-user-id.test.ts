import { createPool, sql, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import z from 'zod';
import dropAuth0UserId from '../actions/2026-12-29T10-00-00.drop-business-users-auth0-user-id.js';
import { createConnectionString } from '../connection-string.js';
import { env } from '../environment.js';
import { assertLocalDatabase } from '../local-db-guard.js';
import { runMigrations } from '../pg-migrator.js';
import { MIGRATIONS } from '../run-pg-migrations.js';
import { dropRole, giveSchemaToRole, runMigrationAs } from './helpers/owner-role.js';

const PREVIOUS_MIGRATION = MIGRATIONS[MIGRATIONS.indexOf(dropAuth0UserId) - 1]!.name;

const TEST_DB_NAME = `accounter_migration_test_drop_auth0_user_id_${Date.now()}`;
/** A role that owns the schema and everything in it, and is no superuser, as in production. */
const OWNER_ROLE = `drop_auth0_user_id_owner_${Date.now()}`;

// Synthetic fixtures only.
const BUSINESS = '00000000-0000-4000-8000-000000000001';
const MEMBER = '00000000-0000-4000-8000-000000000011';
const NEW_MEMBER = '00000000-0000-4000-8000-000000000012';

describe('drop business_users.auth0_user_id migration', () => {
  let rootPool: DatabasePool;
  let testPool: DatabasePool;

  beforeAll(async () => {
    assertLocalDatabase({ ...env.postgres }, 'the drop business_users.auth0_user_id suite');

    rootPool = await createPool(createConnectionString({ ...env.postgres, db: 'postgres' }), {
      // Creating and dropping a database can take long while other suites run.
      statementTimeout: 60_000,
    });
    await rootPool.query(sql.unsafe`CREATE DATABASE ${sql.identifier([TEST_DB_NAME])}`);
    testPool = await createPool(createConnectionString({ ...env.postgres, db: TEST_DB_NAME }), {
      statementTimeout: 60_000,
    });
    await runMigrations({ slonik: testPool, migrations: [...MIGRATIONS], runTo: PREVIOUS_MIGRATION });

    await testPool.transaction(async connection => {
      // Skips the parents of a business, which play no part here.
      await connection.query(sql.unsafe`SET LOCAL session_replication_role = replica`);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.businesses_admin (id, owner_id) VALUES (${BUSINESS}, ${BUSINESS})
      `);
    });
    // With the triggers on: this one creates the account and copies the Auth0 id to it.
    await testPool.query(sql.unsafe`
      INSERT INTO accounter_schema.business_users (user_id, auth0_user_id, business_id, role_id)
      VALUES (${MEMBER}, 'auth0|alice', ${BUSINESS}, 'business_owner')
    `);

    await giveSchemaToRole(testPool, OWNER_ROLE);
    await runMigrationAs(testPool, OWNER_ROLE, dropAuth0UserId);
  }, 180_000);

  afterAll(async () => {
    await testPool?.end();
    if (rootPool) {
      await rootPool.query(
        sql.unsafe`DROP DATABASE IF EXISTS ${sql.identifier([TEST_DB_NAME])} WITH (FORCE)`,
      );
      await dropRole(rootPool, OWNER_ROLE);
      await rootPool.end();
    }
  });

  it('removes the column, its index, the trigger and the function', async () => {
    const leftovers = await testPool.anyFirst(
      sql.type(z.object({ name: z.string() }))`
        SELECT column_name::TEXT AS name
        FROM information_schema.columns
        WHERE table_schema = 'accounter_schema'
          AND table_name = 'business_users'
          AND column_name = 'auth0_user_id'
        UNION ALL
        SELECT relname::TEXT FROM pg_class WHERE relname = 'idx_business_users_auth0_user_id'
        UNION ALL
        SELECT tgname::TEXT FROM pg_trigger WHERE tgname = 'business_users_ensure_account'
        UNION ALL
        SELECT proname::TEXT FROM pg_proc WHERE proname = 'business_users_ensure_account'
      `,
    );
    expect(leftovers).toEqual([]);
  });

  it('keeps the memberships, and the Auth0 id on the account', async () => {
    const members = await testPool.any(
      sql.type(z.object({ user_id: z.string(), role_id: z.string(), auth0_user_id: z.string() }))`
        SELECT bu.user_id, bu.role_id, ua.auth0_user_id
        FROM accounter_schema.business_users bu
        JOIN accounter_schema.user_accounts ua ON ua.id = bu.user_id
      `,
    );
    expect(members).toEqual([
      { user_id: MEMBER, role_id: 'business_owner', auth0_user_id: 'auth0|alice' },
    ]);
  });

  it('takes a membership only for an account that exists', async () => {
    const join = () =>
      testPool.query(sql.unsafe`
        INSERT INTO accounter_schema.business_users (user_id, business_id, role_id)
        VALUES (${NEW_MEMBER}, ${BUSINESS}, 'employee')
      `);
    await expect(join()).rejects.toMatchObject({ constraint: 'business_users_user_account_fkey' });

    await testPool.query(sql.unsafe`
      INSERT INTO accounter_schema.user_accounts (id) VALUES (${NEW_MEMBER})
    `);
    await join();
  });
});
