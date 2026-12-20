import { createPool, sql, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createConnectionString } from '../connection-string.js';
import { env } from '../environment.js';
import { assertLocalDatabase } from '../local-db-guard.js';
import { runPGMigrations } from '../run-pg-migrations.js';

const TEST_DB_NAME = `accounter_migration_test_ledger_lock_${Date.now()}`;

const id = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;

const OWNER = id(1);
const CHARGE = id(2);
const LEGACY = id(10);
const OPEN = id(11);

class Rollback extends Error {}

describe('ledger records lock trigger', () => {
  let rootPool: DatabasePool;
  let testPool: DatabasePool;

  beforeAll(async () => {
    assertLocalDatabase({ ...env.postgres }, 'the ledger records lock trigger migration suite');

    rootPool = await createPool(createConnectionString({ ...env.postgres, db: 'postgres' }), {
      statementTimeout: 5000,
    });
    await rootPool.query(sql.unsafe`CREATE DATABASE ${sql.identifier([TEST_DB_NAME])}`);
    testPool = await createPool(createConnectionString({ ...env.postgres, db: TEST_DB_NAME }), {
      statementTimeout: 60_000,
    });

    await runPGMigrations({ slonik: testPool });

    await testPool.transaction(async connection => {
      // Fixture rows reference each other (businesses <-> financial_entities); skip those keys
      // while seeding. Test transactions below leave triggers and keys on.
      await connection.query(sql.unsafe`SET LOCAL session_replication_role = replica`);
      await connection.query(sql.unsafe`SET LOCAL row_security = off`);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
        VALUES (${OWNER}, 'owner', 'business', ${OWNER})
      `);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.businesses (id, owner_id) VALUES (${OWNER}, ${OWNER})
      `);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.businesses_admin (id, owner_id, ledger_lock)
        VALUES (${OWNER}, ${OWNER}, NULL)
      `);
      await connection.query(sql.unsafe`
        INSERT INTO accounter_schema.charges (id, owner_id) VALUES (${CHARGE}, ${OWNER})
      `);
      await insertRecord(connection, LEGACY, '2025-12-31');
      await insertRecord(connection, OPEN, '2026-02-01');
      await connection.query(sql.unsafe`
        UPDATE accounter_schema.businesses_admin
        SET ledger_lock = '2025-12-31'
        WHERE id = ${OWNER}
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

  type Connection = Parameters<Parameters<DatabasePool['transaction']>[0]>[0];

  function insertRecord(connection: Connection, recordId: string, date: string) {
    return connection.query(sql.unsafe`
      INSERT INTO accounter_schema.ledger_records (
        id, owner_id, charge_id, debit_entity1, debit_local_amount1,
        credit_entity1, credit_local_amount1, currency, invoice_date, value_date
      ) VALUES (
        ${recordId}, ${OWNER}, ${CHARGE}, ${OWNER}, 100,
        ${OWNER}, 100, 'ILS', ${date}::DATE, ${date}::DATE
      )
    `);
  }

  /**
   * Runs the statements in one transaction that is always rolled back. Returns the refusal message,
   * or null when every statement was accepted.
   */
  async function attempt(
    ...statements: ((connection: Connection) => Promise<unknown>)[]
  ): Promise<string | null> {
    try {
      await testPool.transaction(async connection => {
        await connection.query(sql.unsafe`SET LOCAL row_security = off`);
        for (const statement of statements) {
          await statement(connection);
        }
        throw new Rollback();
      });
    } catch (error) {
      if (error instanceof Rollback) {
        return null;
      }
      const cause =
        error instanceof Error && 'cause' in error
          ? (error as { cause?: { code?: string; message?: string } }).cause
          : undefined;
      if (cause?.code === '23514') {
        return cause.message ?? null;
      }
      throw error;
    }
  }

  it('refuses inserting a record dated on or before the lock even through raw SQL', async () => {
    const refusal = await attempt(connection => insertRecord(connection, id(30), '2025-12-31'));
    expect(refusal).toMatch(/Cannot insert ledger record dated on or before the ledger lock date/);
  });

  it('allows inserting a record after the lock date', async () => {
    const refusal = await attempt(connection => insertRecord(connection, id(31), '2026-01-01'));
    expect(refusal).toBeNull();
  });

  it('allows the lock operation to flag a record of the locked period', async () => {
    const refusal = await attempt(connection =>
      connection.query(sql.unsafe`
        UPDATE accounter_schema.ledger_records SET locked = TRUE WHERE id = ${LEGACY}
      `),
    );
    expect(refusal).toBeNull();
  });

  it('refuses changing another column of a flagged record', async () => {
    const refusal = await attempt(
      connection =>
        connection.query(sql.unsafe`
          UPDATE accounter_schema.ledger_records SET locked = TRUE WHERE id = ${OPEN}
        `),
      connection =>
        connection.query(sql.unsafe`
          UPDATE accounter_schema.ledger_records SET description = 'edited' WHERE id = ${OPEN}
        `),
    );
    expect(refusal).toMatch(/is flagged as locked and cannot be changed/);
  });

  it('refuses changing the locked flag together with other columns', async () => {
    const refusal = await attempt(connection =>
      connection.query(sql.unsafe`
        UPDATE accounter_schema.ledger_records
        SET locked = TRUE, description = 'edited'
        WHERE id = ${OPEN}
      `),
    );
    expect(refusal).toMatch(/can only be set by locking the ledger/);
  });

  it('refuses updating a record dated in the locked period', async () => {
    const refusal = await attempt(connection =>
      connection.query(sql.unsafe`
        UPDATE accounter_schema.ledger_records SET description = 'edited' WHERE id = ${LEGACY}
      `),
    );
    expect(refusal).toMatch(/Cannot change ledger record .* dated on or before the ledger lock date/);
  });

  it('refuses updating an open record within the open period', async () => {
    const refusal = await attempt(connection =>
      connection.query(sql.unsafe`
        UPDATE accounter_schema.ledger_records SET description = 'edited' WHERE id = ${OPEN}
      `),
    );
    expect(refusal).toBeNull();
  });

  it('refuses moving an open record into the locked period', async () => {
    const refusal = await attempt(connection =>
      connection.query(sql.unsafe`
        UPDATE accounter_schema.ledger_records
        SET invoice_date = '2025-12-20', value_date = '2025-12-20'
        WHERE id = ${OPEN}
      `),
    );
    expect(refusal).toMatch(/Cannot write ledger record .* dated on or before the ledger lock date/);
  });

  it('refuses deleting a record dated in the locked period', async () => {
    const refusal = await attempt(connection =>
      connection.query(sql.unsafe`
        DELETE FROM accounter_schema.ledger_records WHERE id = ${LEGACY}
      `),
    );
    expect(refusal).toMatch(/Cannot delete ledger record .* dated on or before the ledger lock date/);
  });

  it('refuses deleting a flagged record', async () => {
    const refusal = await attempt(
      connection =>
        connection.query(sql.unsafe`
          UPDATE accounter_schema.ledger_records SET locked = TRUE WHERE id = ${OPEN}
        `),
      connection =>
        connection.query(sql.unsafe`
          DELETE FROM accounter_schema.ledger_records WHERE id = ${OPEN}
        `),
    );
    expect(refusal).toMatch(/is flagged as locked and cannot be deleted/);
  });

  it('allows deleting an unflagged record in the open period', async () => {
    const refusal = await attempt(connection =>
      connection.query(sql.unsafe`
        DELETE FROM accounter_schema.ledger_records WHERE id = ${OPEN}
      `),
    );
    expect(refusal).toBeNull();
  });

  it('allows editing an unflagged record of the locked period after the lock is reopened', async () => {
    const refusal = await attempt(
      connection =>
        connection.query(sql.unsafe`
          UPDATE accounter_schema.businesses_admin SET ledger_lock = NULL WHERE id = ${OWNER}
        `),
      connection =>
        connection.query(sql.unsafe`
          UPDATE accounter_schema.ledger_records SET description = 'edited' WHERE id = ${LEGACY}
        `),
    );
    expect(refusal).toBeNull();
  });
});
