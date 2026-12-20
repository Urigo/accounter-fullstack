import { describe, expect, it, vi } from 'vitest';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { LedgerProvider } from '../ledger.provider.js';

type LockedRecord = {
  id: string;
  locked: boolean;
  owner_id: string;
  invoice_date: string | null;
  value_date: string | null;
};

function makeProvider(records: LockedRecord[], ledgerLock = '2025-12-31') {
  const replaceResult = [{ id: 'moved-record', charge_id: 'base-charge' }];
  const query = vi.fn(async (text: string) => {
    if (text.includes('FOR UPDATE') && text.includes('ledger_records')) {
      return { rows: records, rowCount: records.length };
    }
    if (text.includes('UPDATE accounter_schema.ledger_records')) {
      return { rows: replaceResult, rowCount: replaceResult.length };
    }
    return { rows: [], rowCount: 0 };
  });
  const db = { query, transaction: async (fn: () => Promise<unknown>) => fn() } as unknown as TenantAwareDBClient;
  const adminContextProvider = {
    getVerifiedAdminContext: vi.fn(async () => ({ ownerId: 'owner-1', ledgerLock })),
    adminContextByOwnerIdLoader: { load: vi.fn(async () => ({ ledgerLock })) },
  } as unknown as AdminContextProvider;
  return { provider: new LedgerProvider(db, adminContextProvider), query, db };
}

const params = { assertChargeID: 'base-charge', replaceChargeID: 'merged-charge' } as never;

describe('LedgerProvider.replaceLedgerRecordsChargeId ledger-lock guard', () => {
  it('refuses to move ledger records dated in the locked period', async () => {
    const { provider, query, db } = makeProvider([
      {
        id: 'rec-1',
        locked: false,
        owner_id: 'owner-1',
        invoice_date: '2025-12-20',
        value_date: '2025-12-31',
      },
    ]);

    await expect(provider.replaceLedgerRecordsChargeId(params, db)).rejects.toThrow(
      /Cannot write ledger records dated on or before the ledger lock date/,
    );
    expect(
      query.mock.calls.some(([text]) => String(text).includes('UPDATE accounter_schema.ledger_records')),
    ).toBe(false);
  });

  it('refuses to move a record flagged as locked', async () => {
    const { provider, query, db } = makeProvider([
      {
        id: 'rec-1',
        locked: true,
        owner_id: 'owner-1',
        invoice_date: '2026-01-05',
        value_date: '2026-01-05',
      },
    ]);

    await expect(provider.replaceLedgerRecordsChargeId(params, db)).rejects.toThrow(/locked/i);
    expect(
      query.mock.calls.some(([text]) => String(text).includes('UPDATE accounter_schema.ledger_records')),
    ).toBe(false);
  });

  it('moves records dated after the lock and clears the cache afterwards', async () => {
    const { provider, query, db } = makeProvider([
      {
        id: 'rec-1',
        locked: false,
        owner_id: 'owner-1',
        invoice_date: '2026-01-05',
        value_date: '2026-01-05',
      },
    ]);
    const clearSpy = vi.spyOn(provider, 'clearCache');

    await expect(provider.replaceLedgerRecordsChargeId(params, db)).resolves.toEqual([
      { id: 'moved-record', charge_id: 'base-charge' },
    ]);
    expect(
      query.mock.calls.some(([text]) => String(text).includes('UPDATE accounter_schema.ledger_records')),
    ).toBe(true);
    expect(clearSpy).toHaveBeenCalledTimes(1);
  });
});
