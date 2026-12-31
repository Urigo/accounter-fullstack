import { createPool, sql, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import z from 'zod';
import migration from '../actions/2026-12-31T16-40-00.one-final-copy-of-forms-1322-and-1323.js';
import { createConnectionString } from '../connection-string.js';
import { env } from '../environment.js';
import { assertLocalDatabase } from '../local-db-guard.js';
import { runPGMigrations } from '../run-pg-migrations.js';

const TEST_DB_NAME = `accounter_migration_test_one_final_${Date.now()}`;
const OWNER = '00000000-0000-4000-8000-000000000001';
const TABLES = ['report_1322_finals', 'report_1323_finals'];

const table = (name: string) => sql.identifier(['accounter_schema', name]);
const key = (name: string) => sql.identifier([`${name}_owner_year_key`]);

describe('one final copy of forms 1322 and 1323', () => {
  let rootPool: DatabasePool;
  let testPool: DatabasePool;

  const migrate = () =>
    testPool.transaction(async connection => {
      const statement = await migration.run({ sql: sql.unsafe, connection });
      if (statement) {
        await connection.query(statement);
      }
    });

  const addFinal = (name: string, year: number) =>
    testPool.transaction(async connection => {
      // skips the business's foreign key: only the copies matter here
      await connection.query(sql.unsafe`SET LOCAL session_replication_role = replica`);
      await connection.query(sql.unsafe`
        INSERT INTO ${table(name)} (owner_id, year, final_model) VALUES (${OWNER}, ${year}, '{}')`);
    });

  const count = (name: string) =>
    testPool.oneFirst(
      sql.type(z.object({ count: z.number() }))`SELECT count(*)::int AS count FROM ${table(name)}`,
    );

  beforeAll(async () => {
    assertLocalDatabase({ ...env.postgres }, 'the one final copy migration suite');
    rootPool = await createPool(createConnectionString({ ...env.postgres, db: 'postgres' }), {
      statementTimeout: 5000,
    });
    await rootPool.query(sql.unsafe`CREATE DATABASE ${sql.identifier([TEST_DB_NAME])}`);
    testPool = await createPool(createConnectionString({ ...env.postgres, db: TEST_DB_NAME }), {
      statementTimeout: 60_000,
    });
    await runPGMigrations({ slonik: testPool });
  }, 120_000);

  beforeEach(async () => {
    // as before the migration
    for (const name of TABLES) {
      await testPool.query(sql.unsafe`TRUNCATE ${table(name)}`);
      await testPool.query(
        sql.unsafe`ALTER TABLE ${table(name)} DROP CONSTRAINT IF EXISTS ${key(name)}`,
      );
    }
  });

  afterAll(async () => {
    await testPool?.end();
    await rootPool?.query(
      sql.unsafe`DROP DATABASE IF EXISTS ${sql.identifier([TEST_DB_NAME])} WITH (FORCE)`,
    );
    await rootPool?.end();
  });

  it.each(TABLES)('lets %s hold one copy per year, and can run again', async name => {
    await addFinal(name, 2024);
    await addFinal(name, 2025);
    await migrate();
    await migrate();
    await expect(addFinal(name, 2025)).rejects.toThrow();
    expect(await count(name)).toBe(2);
  });

  it.each(TABLES)('stops at two copies in %s and leaves both', async name => {
    await addFinal(name, 2025);
    await addFinal(name, 2025);
    await expect(migrate()).rejects.toMatchObject({
      cause: {
        message: `${name} has more than one final copy for the same business and year`,
        hint: expect.stringContaining('Nothing was changed'),
      },
    });
    expect(await count(name)).toBe(2);
    // the other table was not left changed either
    const other = TABLES.find(one => one !== name)!;
    await addFinal(other, 2025);
    await addFinal(other, 2025);
    expect(await count(other)).toBe(2);
  });
});
