import { createPool, sql, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import z from 'zod';
import migration from '../actions/2026-12-28T12-00-00.depreciation-categories-official-rates.js';
import { createConnectionString } from '../connection-string.js';
import { OFFICIAL_DEPRECIATION_CATEGORIES } from '../data/official-depreciation-rates.js';
import { upsertOfficialDepreciationCategories } from '../data/upsert-official-depreciation-categories.js';
import { env } from '../environment.js';
import { assertLocalDatabase } from '../local-db-guard.js';
import { runPGMigrations } from '../run-pg-migrations.js';

const TEST_DB_NAME = `accounter_migration_test_depreciation_rates_${Date.now()}`;

/* Rows as a database had them before the migration. All made up. */
const PERSONAL_COMPUTERS = '00000000-0000-4000-8000-0000000000a1';
const EQUIPMENT = '00000000-0000-4000-8000-0000000000a2';
const GOODWILL = '00000000-0000-4000-8000-0000000000a3';
const OWN_SOFTWARE = '00000000-0000-4000-8000-0000000000a4';
const CLIENT_LISTS = '00000000-0000-4000-8000-0000000000a5';
const BRAND_NAMES = '00000000-0000-4000-8000-0000000000a6';
// "Equipment", but at another rate than the official general machinery row
const FAST_EQUIPMENT = '00000000-0000-4000-8000-0000000000a7';

const rowSchema = z.object({
  id: z.string(),
  key: z.string().nullable(),
  name: z.string(),
  name_he: z.string().nullable(),
  legal_reference: z.string().nullable(),
  percentage: z.string(),
  asset_class: z.string().nullable(),
  is_system: z.boolean(),
});

describe('depreciation categories official rates migration', () => {
  let rootPool: DatabasePool;
  let testPool: DatabasePool;

  async function allRows() {
    const rows = await testPool.any(
      sql.type(rowSchema)`
        SELECT id, key, name, name_he, legal_reference, percentage::text AS percentage,
               asset_class::text AS asset_class, is_system
        FROM accounter_schema.depreciation_categories`,
    );
    return new Map(rows.map(row => [row.id, row]));
  }

  async function runMigrationAgain() {
    await testPool.transaction(async connection => {
      const statement = await migration.run({ sql: sql.unsafe, connection });
      if (statement) {
        await connection.query(statement);
      }
    });
  }

  beforeAll(async () => {
    assertLocalDatabase({ ...env.postgres }, 'the depreciation official rates migration suite');

    rootPool = await createPool(createConnectionString({ ...env.postgres, db: 'postgres' }), {
      statementTimeout: 5000,
    });
    await rootPool.query(sql.unsafe`CREATE DATABASE ${sql.identifier([TEST_DB_NAME])}`);
    testPool = await createPool(createConnectionString({ ...env.postgres, db: TEST_DB_NAME }), {
      statementTimeout: 60_000,
    });

    await runPGMigrations({ slonik: testPool });

    // Back to the table as it was before the migration: only rows users added, with two decimals.
    await testPool.query(sql.unsafe`DELETE FROM accounter_schema.depreciation_categories`);
    await testPool.query(sql.unsafe`
      INSERT INTO accounter_schema.depreciation_categories (id, name, percentage) VALUES
        (${PERSONAL_COMPUTERS}, 'Personal Computers', 33.00),
        (${EQUIPMENT}, 'Equipment', 7.00),
        (${GOODWILL}, 'Acquired Goodwill', 10.00),
        (${OWN_SOFTWARE}, 'In-house Software', 33.00),
        (${CLIENT_LISTS}, 'Client Lists', 12.50),
        (${BRAND_NAMES}, 'Brand Names', 0.00),
        (${FAST_EQUIPMENT}, 'Equipment', 15.00)
    `);

    await runMigrationAgain();
  }, 120_000);

  afterAll(async () => {
    await testPool?.end();
    await rootPool?.query(
      sql.unsafe`DROP DATABASE IF EXISTS ${sql.identifier([TEST_DB_NAME])} WITH (FORCE)`,
    );
    await rootPool?.end();
  });

  it('keeps every existing row, with its id, name and rate', async () => {
    const rows = await allRows();
    const kept = (id: string) => [rows.get(id)?.name, Number(rows.get(id)?.percentage)];
    expect(kept(PERSONAL_COMPUTERS)).toEqual(['Personal Computers', 33]);
    expect(kept(EQUIPMENT)).toEqual(['Equipment', 7]);
    expect(kept(GOODWILL)).toEqual(['Acquired Goodwill', 10]);
    expect(kept(OWN_SOFTWARE)).toEqual(['In-house Software', 33]);
    expect(kept(CLIENT_LISTS)).toEqual(['Client Lists', 12.5]);
    expect(kept(BRAND_NAMES)).toEqual(['Brand Names', 0]);
    expect(kept(FAST_EQUIPMENT)).toEqual(['Equipment', 15]);
  });

  it('holds rates with four decimals, existing values unchanged', async () => {
    const rows = await allRows();
    expect(rows.get(CLIENT_LISTS)?.percentage).toBe('12.5000');
    expect(rows.get(PERSONAL_COMPUTERS)?.percentage).toBe('33.0000');
    const carobs = [...rows.values()].find(row => row.key === 'il-1941-b-plantations-carobs');
    expect(carobs?.percentage).toBe('6.6667');
  });

  it('turns an existing row that is an official item into that item, in place', async () => {
    const rows = await allRows();
    expect(rows.get(PERSONAL_COMPUTERS)).toMatchObject({
      key: 'il-1941-b-electronics-personal-computers',
      is_system: true,
      name_he: 'אלקטרוניקה - מחשבים אישיים',
      asset_class: 'COMPUTERS',
    });
    expect(rows.get(EQUIPMENT)).toMatchObject({
      key: 'il-1941-b-machinery-general',
      is_system: true,
      asset_class: 'MACHINERY_AND_EQUIPMENT',
    });
    expect(rows.get(GOODWILL)).toMatchObject({
      key: 'il-2003-goodwill',
      is_system: true,
      asset_class: 'GOODWILL',
    });
    expect(rows.get(GOODWILL)?.legal_reference).toContain('מוניטין');
  });

  it('leaves the other existing rows as user-added categories', async () => {
    const rows = await allRows();
    for (const id of [OWN_SOFTWARE, CLIENT_LISTS, BRAND_NAMES, FAST_EQUIPMENT]) {
      expect(rows.get(id)).toMatchObject({
        key: null,
        is_system: false,
        name_he: null,
        legal_reference: null,
        asset_class: null,
      });
    }
  });

  it('adds every official row once', async () => {
    const rows = [...(await allRows()).values()];
    const official = rows.filter(row => row.is_system);
    expect(official).toHaveLength(OFFICIAL_DEPRECIATION_CATEGORIES.length);
    expect(new Set(official.map(row => row.key))).toEqual(
      new Set(OFFICIAL_DEPRECIATION_CATEGORIES.map(row => row.key)),
    );
    // the four rows that stayed user-added
    expect(rows).toHaveLength(OFFICIAL_DEPRECIATION_CATEGORIES.length + 4);
    for (const row of official) {
      expect(row.legal_reference, row.key ?? '').toBeTruthy();
    }
  });

  it('changes nothing when run again', async () => {
    const before = await allRows();
    await runMigrationAgain();
    expect(await allRows()).toEqual(before);
  });

  it('adopts nothing when two existing rows could be the same official item', async () => {
    const ROLLBACK = new Error('rollback');
    let goodwillRows: { key: string | null; is_system: boolean }[] = [];
    await testPool
      .transaction(async connection => {
        await connection.query(sql.unsafe`
          UPDATE accounter_schema.depreciation_categories
          SET key = NULL, is_system = FALSE
          WHERE id = ${GOODWILL}`);
        await connection.query(sql.unsafe`
          INSERT INTO accounter_schema.depreciation_categories (name, percentage)
          VALUES ('Goodwill of a second purchase', 10)`);
        await upsertOfficialDepreciationCategories(connection);
        goodwillRows = [
          ...(await connection.any(
            sql.type(z.object({ key: z.string().nullable(), is_system: z.boolean() }))`
              SELECT key, is_system
              FROM accounter_schema.depreciation_categories
              WHERE lower(name) LIKE '%goodwill%'
              ORDER BY is_system, name`,
          )),
        ];
        throw ROLLBACK;
      })
      .catch(error => {
        if (error !== ROLLBACK) throw error;
      });

    expect(goodwillRows).toEqual([
      { key: null, is_system: false },
      { key: null, is_system: false },
      { key: 'il-2003-goodwill', is_system: true },
    ]);
  });
});
