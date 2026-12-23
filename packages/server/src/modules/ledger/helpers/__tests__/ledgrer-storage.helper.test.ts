import { describe, expect, it } from 'vitest';
import type { IGetLedgerRecordsByChargesIdsResult } from '../../providers/ledger.provider.js';
import { ledgerRecordsGenerationPartialMatchComparison } from '../ledgrer-storage.helper.js';

type StoredRecord = IGetLedgerRecordsByChargesIdsResult;

const stored = {
  id: 'stored-record-1',
  owner_id: 'owner-1',
  record_type: 'TAX_EXPENSES',
  charge_id: 'charge-1',
  invoice_date: '2025-12-31',
  currency: 'ILS',
  debit_entity1: 'tax-expenses',
  debit_local_amount1: '0',
  credit_entity1: 'tax-business',
  credit_local_amount1: '0',
} as unknown as StoredRecord;

describe('ledgerRecordsGenerationPartialMatchComparison', () => {
  it('removes stored records when the fresh generation produces none', () => {
    // A ledger-less loss-year tax charge regenerates to no records, so the stale deferred-tax
    // record stored for it must be removed. This is the contract storeInitialGeneratedRecords
    // relies on.
    expect(ledgerRecordsGenerationPartialMatchComparison([stored], [])).toEqual({
      toUpdate: [],
      toRemove: [stored],
    });
  });
});
