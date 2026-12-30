import { createPool, sql, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import z from 'zod';
import migration from '../actions/2026-12-29T12-00-00.depreciation-categories-official-rates.js';
import { createConnectionString } from '../connection-string.js';
import { OFFICIAL_DEPRECIATION_CATEGORIES } from '../data/official-depreciation-rates.js';
import { upsertOfficialDepreciationCategories } from '../data/upsert-official-depreciation-categories.js';
import { env } from '../environment.js';
import { assertLocalDatabase } from '../local-db-guard.js';
import { runMigrations } from '../pg-migrator.js';
import { MIGRATIONS, runPGMigrations } from '../run-pg-migrations.js';

const TEST_DB_NAME = `accounter_migration_test_depreciation_rates_${Date.now()}`;

/* Rows as a database had them before the migration. All made up. */
const PERSONAL_COMPUTERS = '00000000-0000-4000-8000-0000000000a1';
const EQUIPMENT = '00000000-0000-4000-8000-0000000000a2';
const GOODWILL = '00000000-0000-4000-8000-0000000000a3';
// goodwill by another name: not the row of the list
const ACQUIRED_GOODWILL = '00000000-0000-4000-8000-0000000000a8';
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

const columnSchema = z.object({
  column_name: z.string(),
  numeric_precision: z.number().nullable(),
  numeric_scale: z.number().nullable(),
});

describe('depreciation categories official rates migration', () => {
  let rootPool: DatabasePool;
  let testPool: DatabasePool;
  let columnsBefore: z.infer<typeof columnSchema>[] = [];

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

    // The database as a deploy finds it: migrated up to the migration before this one, holding
    // the rows users added, with two decimals.
    const previous = MIGRATIONS[MIGRATIONS.findIndex(m => m.name === migration.name) - 1];
    if (!previous) {
      throw new Error('The migration is not in the list, or is the first one');
    }
    await runMigrations({ slonik: testPool, migrations: MIGRATIONS, runTo: previous.name });

    columnsBefore = [
      ...(await testPool.any(sql.type(columnSchema)`
        SELECT column_name, numeric_precision, numeric_scale
        FROM information_schema.columns
        WHERE table_schema = 'accounter_schema' AND table_name = 'depreciation_categories'`)),
    ];

    await testPool.query(sql.unsafe`DELETE FROM accounter_schema.depreciation_categories`);
    await testPool.query(sql.unsafe`
      INSERT INTO accounter_schema.depreciation_categories (id, name, percentage) VALUES
        (${PERSONAL_COMPUTERS}, 'Personal Computers', 33.00),
        (${EQUIPMENT}, 'Equipment', 7.00),
        (${GOODWILL}, 'Goodwill', 10.00),
        (${ACQUIRED_GOODWILL}, 'Acquired Goodwill', 10.00),
        (${OWN_SOFTWARE}, 'In-house Software', 33.00),
        (${CLIENT_LISTS}, 'Client Lists', 12.50),
        (${BRAND_NAMES}, 'Brand Names', 0.00),
        (${FAST_EQUIPMENT}, 'Equipment', 15.00)
    `);

    // The migration itself, the way the migrator applies it.
    await runPGMigrations({ slonik: testPool });
  }, 120_000);

  afterAll(async () => {
    await testPool?.end();
    await rootPool?.query(
      sql.unsafe`DROP DATABASE IF EXISTS ${sql.identifier([TEST_DB_NAME])} WITH (FORCE)`,
    );
    await rootPool?.end();
  });

  it('starts from the table as it was: two decimals and none of the new columns', () => {
    expect(columnsBefore.map(column => column.column_name).sort()).toEqual([
      'id',
      'name',
      'percentage',
    ]);
    expect(columnsBefore.find(column => column.column_name === 'percentage')).toMatchObject({
      numeric_precision: 5,
      numeric_scale: 2,
    });
  });

  it('keeps every existing row, with its id, name and rate', async () => {
    const rows = await allRows();
    const kept = (id: string) => [rows.get(id)?.name, Number(rows.get(id)?.percentage)];
    expect(kept(PERSONAL_COMPUTERS)).toEqual(['Personal Computers', 33]);
    expect(kept(EQUIPMENT)).toEqual(['Equipment', 7]);
    expect(kept(GOODWILL)).toEqual(['Goodwill', 10]);
    expect(kept(ACQUIRED_GOODWILL)).toEqual(['Acquired Goodwill', 10]);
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
    for (const id of [ACQUIRED_GOODWILL, OWN_SOFTWARE, CLIENT_LISTS, BRAND_NAMES, FAST_EQUIPMENT]) {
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
    // the five rows that stayed user-added
    expect(rows).toHaveLength(OFFICIAL_DEPRECIATION_CATEGORIES.length + 5);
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
          VALUES ('GOODWILL', 10)`);
        await upsertOfficialDepreciationCategories(connection);
        goodwillRows = [
          ...(await connection.any(
            sql.type(z.object({ key: z.string().nullable(), is_system: z.boolean() }))`
              SELECT key, is_system
              FROM accounter_schema.depreciation_categories
              WHERE lower(name) = 'goodwill' OR key = 'il-2003-goodwill'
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
  describe('a later correction of a rate', () => {
    const ROLLBACK = new Error('rollback');
    const COMPUTERS_KEY = 'il-1941-b-electronics-personal-computers';

    /**
     * Runs the upsert as a correcting migration would, on a database where the rate of personal
     * computers differs from the list, inside a transaction that is rolled back. Returns the rate
     * the row ended with, or the error.
     */
    async function correct(args: { withAsset: boolean; allow: string[] }) {
      let outcome: { rate?: string; error?: string } = {};
      await testPool
        .transaction(async connection => {
          await connection.query(sql.unsafe`
            UPDATE accounter_schema.depreciation_categories
            SET percentage = 30
            WHERE id = ${PERSONAL_COMPUTERS}`);
          if (args.withAsset) {
            // an asset under the row; its charge and owner are made up, so no foreign keys
            await connection.query(sql.unsafe`SET LOCAL session_replication_role = replica`);
            await connection.query(sql.unsafe`
              INSERT INTO accounter_schema.depreciation
                (charge_id, activation_date, category, owner_id)
              VALUES (
                '00000000-0000-4000-8000-0000000000c1',
                '2024-01-01',
                ${PERSONAL_COMPUTERS},
                '00000000-0000-4000-8000-0000000000b1'
              )`);
            await connection.query(sql.unsafe`SET LOCAL session_replication_role = origin`);
          }
          try {
            await connection.query(sql.unsafe`SAVEPOINT correction`);
            await upsertOfficialDepreciationCategories(connection, {
              allowRateChangeOf: args.allow,
            });
          } catch (error) {
            await connection.query(sql.unsafe`ROLLBACK TO SAVEPOINT correction`);
            outcome = { error: (error as Error).message };
          }
          const rate = await connection.oneFirst(sql.type(z.object({ percentage: z.string() }))`
            SELECT percentage::text AS percentage
            FROM accounter_schema.depreciation_categories
            WHERE id = ${PERSONAL_COMPUTERS}`);
          const forced = await connection.oneFirst(
            sql.type(z.object({ relforcerowsecurity: z.boolean() }))`
              SELECT relforcerowsecurity
              FROM pg_class
              WHERE oid = 'accounter_schema.depreciation'::regclass`,
          );
          expect(forced).toBe(true);
          outcome = { ...outcome, rate };
          throw ROLLBACK;
        })
        .catch(error => {
          if (error !== ROLLBACK) throw error;
        });
      return outcome;
    }

    it('changes the rate of a row no asset is recorded under', async () => {
      expect(await correct({ withAsset: false, allow: [] })).toEqual({ rate: '33.0000' });
    });

    it('refuses to change the rate of a row assets are recorded under', async () => {
      const outcome = await correct({ withAsset: true, allow: [] });
      expect(outcome.rate).toBe('30.0000');
      expect(outcome.error).toContain(COMPUTERS_KEY);
      expect(outcome.error).toContain('allowRateChangeOf');
    });

    it('changes it when the migration names the key', async () => {
      expect(await correct({ withAsset: true, allow: [COMPUTERS_KEY] })).toEqual({
        rate: '33.0000',
      });
    });
  });
});
