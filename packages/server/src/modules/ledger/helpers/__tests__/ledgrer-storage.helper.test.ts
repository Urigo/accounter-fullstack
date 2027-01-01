import { describe, expect, it } from 'vitest';
import { EMPTY_UUID } from '../../../../shared/constants.js';
import type { IGetLedgerRecordsByChargesIdsResult } from '../../types.js';
import { ledgerRecordsGenerationPartialMatchComparison } from '../ledgrer-storage.helper.js';

function record(
  id: string,
  overrides: Partial<IGetLedgerRecordsByChargesIdsResult> = {},
): IGetLedgerRecordsByChargesIdsResult {
  return {
    id,
    credit_entity1: 'tax-authority',
    credit_entity2: null,
    credit_foreign_amount1: null,
    credit_foreign_amount2: null,
    credit_local_amount1: '2300.00',
    credit_local_amount2: null,
    currency: 'ILS',
    debit_entity1: 'tax-expenses',
    debit_entity2: null,
    debit_foreign_amount1: null,
    debit_foreign_amount2: null,
    debit_local_amount1: '2300.00',
    debit_local_amount2: null,
    description: 'Tax expenses for 2025',
    invoice_date: '2025-12-31',
    reference1: null,
    value_date: '2025-12-31',
    ...overrides,
  } as IGetLedgerRecordsByChargesIdsResult;
}

describe('ledgerRecordsGenerationPartialMatchComparison', () => {
  it('removes a stored record when the generation produces nothing', () => {
    const stored = record('stored');

    expect(ledgerRecordsGenerationPartialMatchComparison([stored], [])).toEqual({
      toUpdate: [],
      toRemove: [stored],
    });
  });

  it('removes only the record no generated one replaces, and adds none twice', () => {
    const tax = record('stored-tax');
    const fee = record('stored-fee', {
      credit_entity1: 'bank',
      debit_entity1: 'fees',
      credit_local_amount1: '50.00',
      debit_local_amount1: '50.00',
      description: 'Yearly fee',
    });
    const newFee = { ...fee, id: EMPTY_UUID, reference1: 'REF-1' };

    expect(ledgerRecordsGenerationPartialMatchComparison([fee, tax], [newFee])).toEqual({
      toUpdate: [{ ...newFee, id: 'stored-fee' }],
      toRemove: [tax],
    });
  });
});
