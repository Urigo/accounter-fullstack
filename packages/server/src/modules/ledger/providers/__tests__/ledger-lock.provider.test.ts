import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LedgerLockError } from '../../../../shared/errors.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { IInsertLedgerRecordsParams } from '../../types.js';
import { LedgerProvider } from '../ledger.provider.js';

const OWNER_ID = '00000000-0000-0000-0000-000000000001';
const OTHER_OWNER_ID = '00000000-0000-0000-0000-000000000002';

type LedgerRecordInput = IInsertLedgerRecordsParams['ledgerRecords'][number];

function makeRecord(overrides: Partial<LedgerRecordInput> = {}): LedgerRecordInput {
  return {
    chargeId: '00000000-0000-0000-0000-0000000000c1',
    creditEntity1: '00000000-0000-0000-0000-0000000000e1',
    creditEntity2: null,
    creditForeignAmount1: null,
    creditForeignAmount2: null,
    creditLocalAmount1: 100,
    creditLocalAmount2: null,
    currency: 'ILS',
    debitEntity1: '00000000-0000-0000-0000-0000000000e2',
    debitEntity2: null,
    debitForeignAmount1: null,
    debitForeignAmount2: null,
    debitLocalAmount1: 100,
    debitLocalAmount2: null,
    description: 'test',
    invoiceDate: '2026-01-15' as TimelessDateString,
    ownerId: OWNER_ID,
    reference: null,
    valueDate: '2026-01-15' as TimelessDateString,
    ...overrides,
  };
}

describe('LedgerProvider — ledger lock', () => {
  let query: ReturnType<typeof vi.fn>;
  let transaction: ReturnType<typeof vi.fn>;
  let lockLedgerLockForWrite: ReturnType<typeof vi.fn>;
  let getVerifiedAdminContext: ReturnType<typeof vi.fn>;
  let provider: LedgerProvider;
  let ledgerLocks: Record<string, string | undefined>;

  beforeEach(() => {
    query = vi.fn().mockResolvedValue({ rows: [], rowCount: 0 });
    ledgerLocks = { [OWNER_ID]: '2025-12-31', [OTHER_OWNER_ID]: undefined };
    getVerifiedAdminContext = vi.fn(async () => ({
      ownerId: OWNER_ID,
      defaultLocalCurrency: 'ILS',
      ledgerLock: ledgerLocks[OWNER_ID],
    }));
    lockLedgerLockForWrite = vi.fn(async (ownerId: string) => ledgerLocks[ownerId]);
    const adminContextProvider = {
      getVerifiedAdminContext,
      lockLedgerLockForWrite,
      adminContextByOwnerIdLoader: {
        load: vi.fn(async (ownerId: string) => ({ ownerId, ledgerLock: ledgerLocks[ownerId] })),
      },
    } as unknown as AdminContextProvider;
    const client = { query } as never;
    transaction = vi.fn(async (fn: (c: never) => Promise<unknown>) => fn(client));
    provider = new LedgerProvider(
      { query, transaction } as unknown as TenantAwareDBClient,
      adminContextProvider,
    );
  });

  it('rejects inserting a record with an invoice date on the lock date', async () => {
    await expect(
      provider.insertLedgerRecords({
        ledgerRecords: [makeRecord({ invoiceDate: '2025-12-31' as TimelessDateString })],
      }),
    ).rejects.toBeInstanceOf(LedgerLockError);
    expect(query).not.toHaveBeenCalled();
  });

  it('rejects inserting a record with a value date before the lock date', async () => {
    await expect(
      provider.insertLedgerRecords({
        ledgerRecords: [makeRecord(), makeRecord({ valueDate: '2025-06-01' as TimelessDateString })],
      }),
    ).rejects.toBeInstanceOf(LedgerLockError);
    expect(query).not.toHaveBeenCalled();
  });

  it('allows inserting records dated after the lock date', async () => {
    await provider.insertLedgerRecords({ ledgerRecords: [makeRecord()] });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("uses the record owner's lock date, not the request's", async () => {
    await provider.insertLedgerRecords({
      ledgerRecords: [
        makeRecord({ ownerId: OTHER_OWNER_ID, invoiceDate: '2025-06-01' as TimelessDateString }),
      ],
    });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('allows the insert once the lock is moved back (reopened)', async () => {
    const record = makeRecord({ invoiceDate: '2025-12-31' as TimelessDateString });
    await expect(provider.insertLedgerRecords({ ledgerRecords: [record] })).rejects.toBeInstanceOf(
      LedgerLockError,
    );
    ledgerLocks[OWNER_ID] = '2025-11-30';
    await provider.insertLedgerRecords({ ledgerRecords: [record] });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('reads the stored lock inside the write transaction, not the request cache', async () => {
    // The request context was loaded before the lock was applied and still says unlocked.
    getVerifiedAdminContext.mockResolvedValue({
      ownerId: OWNER_ID,
      defaultLocalCurrency: 'ILS',
      ledgerLock: undefined,
    });
    lockLedgerLockForWrite.mockResolvedValue('2025-12-31');

    await expect(
      provider.insertLedgerRecords({
        ledgerRecords: [makeRecord({ invoiceDate: '2025-12-31' as TimelessDateString })],
      }),
    ).rejects.toBeInstanceOf(LedgerLockError);
    expect(lockLedgerLockForWrite).toHaveBeenCalledWith(OWNER_ID, expect.anything());
    expect(query).not.toHaveBeenCalled();
  });

  it('locks the admin row before the insert, so a concurrent lock waits for it', async () => {
    const order: string[] = [];
    lockLedgerLockForWrite.mockImplementation(async (ownerId: string) => {
      order.push('lock-row');
      return ledgerLocks[ownerId];
    });
    query.mockImplementation(async (text: string) => {
      order.push(String(text).includes('INSERT INTO') ? 'insert' : 'other');
      return { rows: [], rowCount: 0 };
    });

    await provider.insertLedgerRecords({ ledgerRecords: [makeRecord()] });

    expect(order).toEqual(['lock-row', 'insert']);
  });

  describe('insertInitialLedgerRecords', () => {
    const CHARGE_ID = '00000000-0000-0000-0000-0000000000c1';

    it('refuses the initial store when the lock was committed after the request read', async () => {
      getVerifiedAdminContext.mockResolvedValue({
        ownerId: OWNER_ID,
        defaultLocalCurrency: 'ILS',
        ledgerLock: undefined,
      });
      lockLedgerLockForWrite.mockResolvedValue('2025-12-31');

      await expect(
        provider.insertInitialLedgerRecords(CHARGE_ID, [
          makeRecord({ invoiceDate: '2025-12-31' as TimelessDateString }),
        ]),
      ).rejects.toBeInstanceOf(LedgerLockError);
      expect(query).not.toHaveBeenCalled();
    });

    it('locks the admin row, then the charge and its records, then inserts', async () => {
      ledgerLocks[OWNER_ID] = undefined;
      const order: string[] = [];
      lockLedgerLockForWrite.mockImplementation(async () => {
        order.push('lock-row');
        return undefined;
      });
      query.mockImplementation(async (text: string) => {
        const sql = String(text);
        if (sql.includes('FOR NO KEY UPDATE')) {
          order.push('charge');
          return { rows: [{ id: CHARGE_ID }], rowCount: 1 };
        }
        if (sql.includes('FOR UPDATE')) {
          order.push('records');
          return { rows: [], rowCount: 0 };
        }
        if (sql.includes('INSERT INTO')) {
          order.push('insert');
        }
        return { rows: [], rowCount: 0 };
      });

      await provider.insertInitialLedgerRecords(CHARGE_ID, [makeRecord()]);

      expect(order).toEqual(['lock-row', 'lock-row', 'charge', 'records', 'insert']);
      expect(transaction).toHaveBeenCalledTimes(1);
    });
  });

  describe('updateLedgerRecord', () => {
    const LEDGER_ID = '00000000-0000-0000-0000-0000000000r1';
    let storedRecord: { invoice_date: string; value_date: string; locked: boolean };

    beforeEach(() => {
      storedRecord = { invoice_date: '2026-01-15', value_date: '2026-01-15', locked: false };
      query.mockImplementation(async (text: string) => {
        if (text.includes('WHERE id IN')) {
          return { rows: [{ id: LEDGER_ID, owner_id: OWNER_ID, ...storedRecord }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      });
    });

    const updateCalls = () =>
      query.mock.calls.filter(([text]) => String(text).includes('UPDATE accounter_schema.ledger_records'));

    it('rejects updating a record that is in the locked period', async () => {
      storedRecord.value_date = '2025-12-31';
      await expect(
        provider.updateLedgerRecord({ ledgerId: LEDGER_ID, description: 'x' }),
      ).rejects.toBeInstanceOf(LedgerLockError);
      expect(updateCalls()).toHaveLength(0);
    });

    it('rejects moving an unlocked record into the locked period', async () => {
      await expect(
        provider.updateLedgerRecord({
          ledgerId: LEDGER_ID,
          invoiceDate: '2025-12-15' as TimelessDateString,
        }),
      ).rejects.toBeInstanceOf(LedgerLockError);
      expect(updateCalls()).toHaveLength(0);
    });

    it('rejects updating a flagged record even when it is dated after the lock date', async () => {
      // e.g. a reported record, after the lock date was moved back to reopen the period
      storedRecord.locked = true;
      await expect(
        provider.updateLedgerRecord({ ledgerId: LEDGER_ID, description: 'x' }),
      ).rejects.toBeInstanceOf(LedgerLockError);
      expect(updateCalls()).toHaveLength(0);
    });

    it('rejects deleting a flagged record even when it is dated after the lock date', async () => {
      storedRecord.locked = true;
      await expect(provider.deleteLedgerRecordsByIdLoader.load(LEDGER_ID)).rejects.toBeInstanceOf(
        LedgerLockError,
      );
      expect(
        query.mock.calls.filter(([text]) => String(text).includes('DELETE FROM')),
      ).toHaveLength(0);
    });

    it('allows deleting an unflagged record within the open period', async () => {
      await provider.deleteLedgerRecordsByIdLoader.load(LEDGER_ID);
      expect(
        query.mock.calls.filter(([text]) => String(text).includes('DELETE FROM')),
      ).toHaveLength(1);
    });

    it('after reopening, allows new entries in the reopened window but not edits to flagged records', async () => {
      ledgerLocks[OWNER_ID] = '2025-11-30';
      storedRecord = { invoice_date: '2025-12-15', value_date: '2025-12-15', locked: true };

      await provider.insertLedgerRecords({
        ledgerRecords: [makeRecord({ invoiceDate: '2025-12-20' as TimelessDateString })],
      });
      expect(
        query.mock.calls.filter(([text]) => String(text).includes('INSERT INTO')),
      ).toHaveLength(1);

      await expect(
        provider.updateLedgerRecord({ ledgerId: LEDGER_ID, description: 'x' }),
      ).rejects.toBeInstanceOf(LedgerLockError);
    });

    it('allows updating an unlocked record within the open period', async () => {
      await provider.updateLedgerRecord({
        ledgerId: LEDGER_ID,
        invoiceDate: '2026-02-01' as TimelessDateString,
      });
      expect(updateCalls()).toHaveLength(1);
    });

    it('rejects an update when the stored lock was committed after the request read', async () => {
      getVerifiedAdminContext.mockResolvedValue({
        ownerId: OWNER_ID,
        defaultLocalCurrency: 'ILS',
        ledgerLock: undefined,
      });
      lockLedgerLockForWrite.mockResolvedValue('2025-12-31');
      storedRecord = { invoice_date: '2025-12-31', value_date: '2025-12-31', locked: false };

      await expect(
        provider.updateLedgerRecord({ ledgerId: LEDGER_ID, description: 'x' }),
      ).rejects.toBeInstanceOf(LedgerLockError);
      expect(updateCalls()).toHaveLength(0);
    });
  });

  describe('deleteLedgerRecordsByChargeIds', () => {
    const CHARGE_ID = '00000000-0000-0000-0000-0000000000c1';

    function clientReturning(row: Record<string, unknown>) {
      const clientQuery = vi.fn(async (text: string) =>
        String(text).includes('FOR UPDATE')
          ? { rows: [{ id: 'r1', owner_id: OWNER_ID, ...row }], rowCount: 1 }
          : { rows: [], rowCount: 0 },
      );
      const deletes = () =>
        clientQuery.mock.calls.filter(([text]) => String(text).includes('DELETE FROM'));
      return { client: { query: clientQuery } as never, deletes };
    }

    it('rejects deleting records dated in the locked period', async () => {
      const { client, deletes } = clientReturning({
        locked: false,
        invoice_date: '2025-12-15',
        value_date: '2026-01-02',
      });
      await expect(
        provider.deleteLedgerRecordsByChargeIds([CHARGE_ID], client),
      ).rejects.toBeInstanceOf(LedgerLockError);
      expect(deletes()).toHaveLength(0);
    });

    it('rejects deleting flagged records dated after the lock date', async () => {
      const { client, deletes } = clientReturning({
        locked: true,
        invoice_date: '2026-02-01',
        value_date: '2026-02-01',
      });
      await expect(
        provider.deleteLedgerRecordsByChargeIds([CHARGE_ID], client),
      ).rejects.toBeInstanceOf(LedgerLockError);
      expect(deletes()).toHaveLength(0);
    });

    it('deletes unflagged records within the open period', async () => {
      const { client, deletes } = clientReturning({
        locked: false,
        invoice_date: '2026-02-01',
        value_date: '2026-02-01',
      });
      await provider.deleteLedgerRecordsByChargeIds([CHARGE_ID], client);
      expect(deletes()).toHaveLength(1);
    });

    it('rejects the delete against the stored lock even when the request cache says unlocked', async () => {
      getVerifiedAdminContext.mockResolvedValue({
        ownerId: OWNER_ID,
        defaultLocalCurrency: 'ILS',
        ledgerLock: undefined,
      });
      lockLedgerLockForWrite.mockResolvedValue('2025-12-31');
      const { client, deletes } = clientReturning({
        locked: false,
        invoice_date: '2025-12-15',
        value_date: '2025-12-15',
      });

      await expect(
        provider.deleteLedgerRecordsByChargeIds([CHARGE_ID], client),
      ).rejects.toBeInstanceOf(LedgerLockError);
      expect(deletes()).toHaveLength(0);
    });
  });

  describe('lockChargeLedger', () => {
    const CHARGE_ID = '00000000-0000-0000-0000-0000000000c1';

    it('locks the admin row before the charge and its records', async () => {
      const order: string[] = [];
      lockLedgerLockForWrite.mockImplementation(async () => {
        order.push('lock-row');
        return undefined;
      });
      const clientQuery = vi.fn(async (text: string) => {
        const sql = String(text);
        if (sql.includes('FOR NO KEY UPDATE')) {
          order.push('charge');
          return { rows: [{ id: CHARGE_ID }], rowCount: 1 };
        }
        if (sql.includes('FOR UPDATE')) {
          order.push('records');
          return { rows: [], rowCount: 0 };
        }
        return { rows: [], rowCount: 0 };
      });

      await provider.lockChargeLedger(CHARGE_ID, { query: clientQuery } as never);

      expect(order).toEqual(['lock-row', 'charge', 'records']);
    });
  });
});
