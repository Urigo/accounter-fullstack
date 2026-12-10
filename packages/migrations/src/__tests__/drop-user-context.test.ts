import { createPool, sql, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import z from 'zod';
import dropUserContext from '../actions/2026-12-15T12-00-00.drop-user-context.js';
import { createConnectionString } from '../connection-string.js';
import { env } from '../environment.js';
import { assertLocalDatabase } from '../local-db-guard.js';
import { runMigrations } from '../pg-migrator.js';
import { MIGRATIONS } from '../run-pg-migrations.js';

const TEST_DB_NAME = `accounter_migration_test_drop_user_context_${Date.now()}`;

/** The migration before the one under test: the fixture is seeded into the schema it leaves. */
const PREVIOUS_MIGRATION = MIGRATIONS[MIGRATIONS.indexOf(dropUserContext) - 1]!.name;

const OWNER_ID = '00000000-0000-4000-8000-000000000001';

describe('drop user_context migration', () => {
  let rootPool: DatabasePool;
  let testPool: DatabasePool;

  beforeAll(async () => {
    assertLocalDatabase({ ...env.postgres }, 'the drop user_context migration suite');

    rootPool = await createPool(createConnectionString({ ...env.postgres, db: 'postgres' }), {
      statementTimeout: 5000,
    });
    await rootPool.query(sql.unsafe`CREATE DATABASE ${sql.identifier([TEST_DB_NAME])}`);
    testPool = await createPool(createConnectionString({ ...env.postgres, db: TEST_DB_NAME }), {
      statementTimeout: 60_000,
    });

    await runMigrations({ slonik: testPool, migrations: [...MIGRATIONS], runTo: PREVIOUS_MIGRATION });

    // A user_context row written after the admin context moved (by code that still wrote it), so
    // its owner has no admin context on businesses_admin.
    await testPool.transaction(async connection => {
      await connection.query(sql.unsafe`SET LOCAL session_replication_role = replica`);
      await connection.query(sql.unsafe`SET LOCAL row_security = off`);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
        VALUES (${OWNER_ID}, 'owner', 'business', ${OWNER_ID})
      `);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.businesses (id, owner_id) VALUES (${OWNER_ID}, ${OWNER_ID})
      `);
      const p = OWNER_ID;
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.user_context (
          owner_id, default_tax_category_id, vat_business_id, input_vat_tax_category_id,
          output_vat_tax_category_id, tax_business_id, tax_expenses_tax_category_id,
          social_security_business_id, exchange_rate_tax_category_id,
          income_exchange_rate_tax_category_id, exchange_rate_revaluation_tax_category_id,
          fee_tax_category_id, general_fee_tax_category_id, fine_tax_category_id,
          untaxable_gifts_tax_category_id, balance_cancellation_tax_category_id,
          development_foreign_tax_category_id, development_local_tax_category_id,
          expenses_to_pay_tax_category_id, expenses_in_advance_tax_category_id,
          income_to_collect_tax_category_id, salary_excess_expenses_tax_category_id
        ) VALUES (
          ${p}, ${p}, ${p}, ${p}, ${p}, ${p}, ${p}, ${p}, ${p}, ${p}, ${p}, ${p}, ${p}, ${p}, ${p},
          ${p}, ${p}, ${p}, ${p}, ${p}, ${p}, ${p}
        )
      `);
    });
  }, 180_000);

  afterAll(async () => {
    if (testPool) {
      await testPool.end();
    }
    if (rootPool) {
      try {
        await rootPool.query(sql.unsafe`
          SELECT pg_terminate_backend(pg_stat_activity.pid)
          FROM pg_stat_activity
          WHERE pg_stat_activity.datname = ${TEST_DB_NAME}
            AND pid <> pg_backend_pid();
        `);
        await rootPool.query(sql.unsafe`DROP DATABASE IF EXISTS ${sql.identifier([TEST_DB_NAME])}`);
      } catch (e) {
        console.error('Failed to cleanup test database', e);
      }
      await rootPool.end();
    }
  });

  const tables = () =>
    testPool.any(
      sql.type(z.object({ relname: z.string(), relforcerowsecurity: z.boolean() }))`
        SELECT relname::text AS relname, relforcerowsecurity
        FROM pg_class
        WHERE relnamespace = 'accounter_schema'::regnamespace
          AND relname IN ('businesses_admin', 'user_context')
        ORDER BY relname
      `,
    );

  it('refuses to drop a context that is not on businesses_admin, and drops it once it is', async () => {
    await expect(
      runMigrations({ slonik: testPool, migrations: [...MIGRATIONS], runTo: dropUserContext.name }),
    ).rejects.toThrow(`the admin context of ${OWNER_ID} is not on businesses_admin`);
    // Rolled back whole: the table and its row level security are as they were.
    expect(await tables()).toEqual([
      { relname: 'businesses_admin', relforcerowsecurity: true },
      { relname: 'user_context', relforcerowsecurity: true },
    ]);

    await testPool.transaction(async connection => {
      await connection.query(sql.unsafe`SET LOCAL row_security = off`);
      await connection.query(sql.unsafe`DELETE FROM accounter_schema.user_context`);
    });
    await runMigrations({ slonik: testPool, migrations: [...MIGRATIONS], runTo: dropUserContext.name });

    expect(await tables()).toEqual([{ relname: 'businesses_admin', relforcerowsecurity: true }]);
  });
});
