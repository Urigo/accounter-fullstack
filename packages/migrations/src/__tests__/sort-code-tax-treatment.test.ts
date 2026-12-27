import { createPool, sql, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import z from 'zod';
import migration from '../actions/2026-12-22T10-00-00.sort-code-tax-treatment.js';
import rndDepreciationMigration from '../actions/2026-12-28T10-00-00.rnd-depreciation-tax-treatment.js';
import { createConnectionString } from '../connection-string.js';
import { env } from '../environment.js';
import { assertLocalDatabase } from '../local-db-guard.js';
import { runPGMigrations } from '../run-pg-migrations.js';

const TEST_DB_NAME = `accounter_migration_test_sort_code_tax_${Date.now()}`;

const OWNER_A = '00000000-0000-4000-8000-000000000001';
const OWNER_B = '00000000-0000-4000-8000-000000000002';

const rowSchema = z.object({
  owner_id: z.string(),
  key: z.number(),
  tax_treatment: z.string().nullable(),
});

describe('sort code tax treatment migration', () => {
  let rootPool: DatabasePool;
  let testPool: DatabasePool;

  beforeAll(async () => {
    assertLocalDatabase({ ...env.postgres }, 'the sort code tax treatment migration suite');

    rootPool = await createPool(createConnectionString({ ...env.postgres, db: 'postgres' }), {
      statementTimeout: 5000,
    });
    await rootPool.query(sql.unsafe`CREATE DATABASE ${sql.identifier([TEST_DB_NAME])}`);
    testPool = await createPool(createConnectionString({ ...env.postgres, db: TEST_DB_NAME }), {
      statementTimeout: 60_000,
    });

    await runPGMigrations({ slonik: testPool });

    await testPool.transaction(async connection => {
      // Skip the owners' foreign keys and RLS: only the sort codes matter here.
      await connection.query(sql.unsafe`SET LOCAL session_replication_role = replica`);
      await connection.query(sql.unsafe`SET LOCAL row_security = off`);
      // Sort codes as they were before the migration: no treatment, except one an owner already
      // chose (the migration must not overwrite it).
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.sort_codes (key, name, owner_id, tax_treatment) VALUES
          (931, 'Reserves', ${OWNER_A}, NULL),
          (990, 'Financing', ${OWNER_A}, NULL),
          (991, 'Special rate income', ${OWNER_A}, NULL),
          (945, 'Business trips', ${OWNER_A}, NULL),
          (922, 'Computing', ${OWNER_A}, NULL),
          (930, 'Salaries', ${OWNER_A}, NULL),
          (100, 'Bank', ${OWNER_A}, NULL),
          (931, 'Salaries', ${OWNER_B}, 'REGULAR_RATE_INCOME'),
          (990, 'Financing', ${OWNER_B}, NULL)
      `);
    });

    // Run it again over the existing rows: it must be safe to repeat
    await testPool.transaction(async connection => {
      const statement = await migration.run({ sql: sql.unsafe, connection });
      if (statement) {
        await connection.query(statement);
      }
    });
  }, 120_000);

  afterAll(async () => {
    await testPool?.end();
    await rootPool?.query(
      sql.unsafe`DROP DATABASE IF EXISTS ${sql.identifier([TEST_DB_NAME])} WITH (FORCE)`,
    );
    await rootPool?.end();
  });

  async function treatments() {
    return testPool.transaction(async connection => {
      await connection.query(sql.unsafe`SET LOCAL row_security = off`);
      const rows = await connection.any(
        sql.type(rowSchema)`
          SELECT owner_id, key, tax_treatment::text AS tax_treatment
          FROM accounter_schema.sort_codes
          ORDER BY owner_id, key`,
      );
      return new Map(rows.map(row => [`${row.owner_id}:${row.key}`, row.tax_treatment]));
    });
  }

  it('gives every tenant the treatment the server applied by number', async () => {
    const byKey = await treatments();
    expect(byKey.get(`${OWNER_A}:931`)).toBe('RESERVES');
    expect(byKey.get(`${OWNER_A}:990`)).toBe('NONTAXABLE_LINKAGE');
    expect(byKey.get(`${OWNER_A}:991`)).toBe('REGULAR_RATE_INCOME');
    expect(byKey.get(`${OWNER_A}:945`)).toBe('BUSINESS_TRIPS');
    expect(byKey.get(`${OWNER_A}:922`)).toBe('NON_DEDUCTIBLE_RND');
    expect(byKey.get(`${OWNER_B}:990`)).toBe('NONTAXABLE_LINKAGE');
  });

  it('leaves other sort codes without a treatment', async () => {
    const byKey = await treatments();
    expect(byKey.get(`${OWNER_A}:930`)).toBeNull();
    expect(byKey.get(`${OWNER_A}:100`)).toBeNull();
  });

  it('keeps a treatment that is already set', async () => {
    const byKey = await treatments();
    expect(byKey.get(`${OWNER_B}:931`)).toBe('REGULAR_RATE_INCOME');
  });

  it('adds RND_DEPRECIATION as a treatment no sort code has, and can run again', async () => {
    // again, in a transaction of its own as the migrator runs it
    await testPool.transaction(async connection => {
      await connection.query(rndDepreciationMigration.run({ sql: sql.unsafe }));
    });

    const values = await testPool.anyFirst(
      sql.type(z.object({ value: z.string() }))`
        SELECT unnest(enum_range(NULL::accounter_schema.sort_code_tax_treatment))::text AS value`,
    );
    expect(values).toContain('RND_DEPRECIATION');
    expect([...(await treatments()).values()]).not.toContain('RND_DEPRECIATION');

    // an owner can set it, and only that sort code gets it
    await testPool.transaction(async connection => {
      await connection.query(sql.unsafe`SET LOCAL row_security = off`);
      await connection.query(sql.unsafe`
        UPDATE accounter_schema.sort_codes SET tax_treatment = 'RND_DEPRECIATION'
        WHERE owner_id = ${OWNER_A} AND key = 930`);
    });
    const byKey = await treatments();
    expect(byKey.get(`${OWNER_A}:930`)).toBe('RND_DEPRECIATION');
    expect(byKey.get(`${OWNER_A}:922`)).toBe('NON_DEDUCTIBLE_RND');
    await testPool.transaction(async connection => {
      await connection.query(sql.unsafe`SET LOCAL row_security = off`);
      await connection.query(sql.unsafe`
        UPDATE accounter_schema.sort_codes SET tax_treatment = NULL
        WHERE owner_id = ${OWNER_A} AND key = 930`);
    });
  });

  it('restores forced row level security on sort_codes', async () => {
    const forced = await testPool.oneFirst(
      sql.type(z.object({ relforcerowsecurity: z.boolean() }))`
        SELECT relforcerowsecurity FROM pg_class
        WHERE oid = 'accounter_schema.sort_codes'::regclass`,
    );
    expect(forced).toBe(true);
  });
});
