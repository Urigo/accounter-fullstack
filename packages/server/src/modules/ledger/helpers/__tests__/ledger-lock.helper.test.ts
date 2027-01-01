import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { LedgerProvider } from '../../providers/ledger.provider.js';
import { findChargesWithFrozenRecords } from '../ledger-lock.js';

const LOCK_DATE = '2024-12-31';

const recordsByCharge: Record<string, object[]> = {
  open: [{ locked: false, invoice_date: '2025-01-01', value_date: '2025-01-05' }],
  'invoice-date': [
    { locked: false, invoice_date: '2025-02-01', value_date: '2025-02-01' },
    { locked: false, invoice_date: '2024-12-31', value_date: '2025-01-05' },
  ],
  'value-date': [{ locked: false, invoice_date: '2025-01-05', value_date: '2024-12-31' }],
  flagged: [{ locked: true, invoice_date: '2025-01-05', value_date: '2025-01-05' }],
  'no-records': [],
};

const injector = {
  get: (token: unknown) =>
    token === LedgerProvider
      ? { getLedgerRecordsByChargesIdLoader: { load: async (id: string) => recordsByCharge[id] } }
      : undefined,
} as unknown as Injector;

describe('findChargesWithFrozenRecords', () => {
  it('finds the charges with a record that is flagged or dated in the locked period', async () => {
    expect(
      await findChargesWithFrozenRecords(Object.keys(recordsByCharge), injector, LOCK_DATE),
    ).toEqual(new Set(['invoice-date', 'value-date', 'flagged']));
  });

  it('goes by the flag alone without a lock date', async () => {
    expect(
      await findChargesWithFrozenRecords(Object.keys(recordsByCharge), injector, null),
    ).toEqual(new Set(['flagged']));
  });
});
