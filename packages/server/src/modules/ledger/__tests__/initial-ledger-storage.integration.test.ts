import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildAdminContextFromDb } from '../../../__tests__/helpers/admin-context-builder.js';
import { TestDatabase } from '../../../__tests__/helpers/db-setup.js';
import { qualifyTable } from '../../../__tests__/helpers/test-db-config.js';
import { LedgerLockError } from '../../../shared/errors.js';
import { Currency } from '../../../shared/enums.js';
import type { LedgerProto, TimelessDateString } from '../../../shared/types/index.js';
import { createLedgerTestContext } from '../../../test-utils/ledger-injector.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import {
  convertToStorageInputRecord,
  storeInitialGeneratedRecords,
} from '../helpers/ledgrer-storage.helper.js';
import { LedgerProvider } from '../providers/ledger.provider.js';
import { queryPastLedgerLockTrigger } from '../../../__tests__/helpers/locked-ledger-records.js';

/*
 * The first ledger of a charge is stored by whichever read gets there first: two fields of one
 * response, a prefetch and a click, two tabs. Each checks that the charge has no records and then
 * inserts, so without a lock they all insert. These tests run those readers at once, on separate
 * connections (separate requests) and on one (one request, sharing its DataLoader cache).
 */

describe('Storing a charge’s first ledger', () => {
  let db: TestDatabase;
  let pool: Pool;
  let ownerId: string;
  let debitEntity: string;
  let chargeId: string;

  async function asOwner<T>(fn: (client: import('pg').PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `SELECT
          set_config('app.current_business_id', $1, true),
          set_config('app.current_user_id', $1, true),
          set_config('app.auth_type', 'session', true)`,
        [ownerId],
      );
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  const storedCount = () =>
    asOwner(async client => {
      const { rows } = await client.query<{ count: string }>(
        `SELECT count(*) FROM ${qualifyTable('ledger_records')} WHERE charge_id = $1`,
        [chargeId],
      );
      return Number(rows[0]!.count);
    });

  const storedIds = () =>
    asOwner(async client => {
      const { rows } = await client.query<{ id: string }>(
        `SELECT id FROM ${qualifyTable('ledger_records')} WHERE charge_id = $1 ORDER BY id`,
        [chargeId],
      );
      return rows.map(row => row.id);
    });

  const newContext = () => createLedgerTestContext({ pool, moduleId: 'ledger', businessId: ownerId });

  function records(): LedgerProto[] {
    const date = '2024-03-10' as TimelessDateString;
    const base = {
      currency: Currency.Ils,
      invoiceDate: date,
      valueDate: date,
      isCreditorCounterparty: false,
      ownerId,
      chargeId,
    };
    return [
      {
        ...base,
        id: randomUUID(),
        debitAccountID1: debitEntity,
        localCurrencyDebitAmount1: 100,
        creditAccountID1: ownerId,
        localCurrencyCreditAmount1: 100,
        description: 'first',
      },
      {
        ...base,
        id: randomUUID(),
        debitAccountID1: debitEntity,
        localCurrencyDebitAmount1: 17,
        creditAccountID1: ownerId,
        localCurrencyCreditAmount1: 17,
        description: 'second',
      },
    ];
  }

  beforeAll(async () => {
    db = new TestDatabase();
    pool = await db.connect();
    await db.ensureLatestSchema();
    await db.seedAdmin();

    const client = await pool.connect();
    try {
      const adminContext = await buildAdminContextFromDb(client);
      ownerId = adminContext.ownerId;
      debitEntity = adminContext.defaultTaxCategoryId;
    } finally {
      client.release();
    }
  });

  afterEach(async () => {
    await asOwner(async client => {
      await queryPastLedgerLockTrigger(
        client,
        `DELETE FROM ${qualifyTable('ledger_records')} WHERE charge_id = $1`,
        [chargeId],
      );
      await client.query(`DELETE FROM ${qualifyTable('charges')} WHERE id = $1`, [chargeId]);
    });
  });

  afterAll(async () => {
    // The shared pool is closed by the vitest global teardown.
  });

  async function newCharge() {
    chargeId = randomUUID();
    await asOwner(client =>
      client.query(
        `INSERT INTO ${qualifyTable('charges')} (id, owner_id, user_description)
         VALUES ($1, $2, 'initial ledger storage test')`,
        [chargeId, ownerId],
      ),
    );
  }

  it('stores it once when several requests store it at once', async () => {
    await newCharge();
    const contexts = Array.from({ length: 4 }, newContext);
    // Each request has read the empty ledger before any of them stores, as a response's earlier
    // fields (the records, the count) do.
    await Promise.all(
      contexts.map(context =>
        context.injector.get(LedgerProvider).getLedgerRecordsByChargesIdLoader.load(chargeId),
      ),
    );

    await Promise.all(
      contexts.map(context => storeInitialGeneratedRecords(chargeId, records(), context.injector)),
    );

    expect(await storedCount()).toBe(2);
  });

  it('stores it once when one request stores it from several fields at once', async () => {
    await newCharge();
    const context = newContext();
    await context.injector.get(LedgerProvider).getLedgerRecordsByChargesIdLoader.load(chargeId);

    await Promise.all([
      storeInitialGeneratedRecords(chargeId, records(), context.injector),
      storeInitialGeneratedRecords(chargeId, records(), context.injector),
    ]);

    expect(await storedCount()).toBe(2);
    // The cache no longer holds the empty ledger it read before the insert.
    const cached = await context.injector
      .get(LedgerProvider)
      .getLedgerRecordsByChargesIdLoader.load(chargeId);
    expect(cached).toHaveLength(2);
  });

  it('leaves a charge that already has records alone', async () => {
    await newCharge();
    await storeInitialGeneratedRecords(chargeId, records(), newContext().injector);

    const inserted = await newContext()
      .injector.get(LedgerProvider)
      .insertInitialLedgerRecords(
        chargeId,
        records()
          .slice(0, 1)
          .map(record => convertToStorageInputRecord(record, ownerId)),
      );

    expect(inserted).toEqual([]);
    expect(await storedCount()).toBe(2);
  });

  it('holds the charge’s records against the ledger lock until its write commits', async () => {
    await newCharge();
    await storeInitialGeneratedRecords(chargeId, records(), newContext().injector);
    const context = newContext();

    await context.injector.get(TenantAwareDBClient).transaction(async client => {
      const stored = await context.injector.get(LedgerProvider).lockChargeLedger(chargeId, client);
      expect(stored).toHaveLength(2);
      expect(stored!.every(record => !record.locked)).toBe(true);

      // The ledger lock is an UPDATE of the records from another request. It has to wait for this
      // transaction, so the locked flags read above still hold when it deletes or replaces them.
      await expect(
        asOwner(async other => {
          await other.query(`SET LOCAL lock_timeout = '300ms'`);
          await other.query(
            `UPDATE ${qualifyTable('ledger_records')} SET locked = TRUE WHERE charge_id = $1`,
            [chargeId],
          );
        }),
      ).rejects.toMatchObject({ code: '55P03' });
    });
  });

  it('rolls back a ledger write that meets a flagged record, inserts and all', async () => {
    await newCharge();
    await storeInitialGeneratedRecords(chargeId, records(), newContext().injector);
    await asOwner(client =>
      client.query(`UPDATE ${qualifyTable('ledger_records')} SET locked = TRUE WHERE charge_id = $1`, [
        chargeId,
      ]),
    );
    const before = await storedIds();
    const { injector } = newContext();
    const ledgerProvider = injector.get(LedgerProvider);

    // As regenerateLedgerRecords writes: insert the new records, delete the replaced ones.
    await expect(
      injector.get(TenantAwareDBClient).transaction(async client => {
        const stored = await ledgerProvider.lockChargeLedger(chargeId, client);
        await ledgerProvider.insertLedgerRecords(
          { ledgerRecords: records().map(record => convertToStorageInputRecord(record, ownerId)) },
          client,
        );
        await ledgerProvider.deleteLedgerRecordsOnClient(stored!, client);
      }),
    ).rejects.toBeInstanceOf(LedgerLockError);

    // The flagged records are still there, and the records inserted before the refusal are not.
    expect(await storedIds()).toEqual(before);
  });
});
