import { describe, expect, it } from 'vitest';
import type { ChargeForChargesTableFieldsFragment } from '../../../gql/graphql.js';
import { convertChargeFragmentToTableRow } from '../charges-table.js';

// `getFragmentData` is an identity function at runtime, so a plain object stands in for the
// fragment (the deferred suggestions fragment is simply absent).
function makeCharge(overrides: Record<string, unknown> = {}): ChargeForChargesTableFieldsFragment {
  return {
    id: 'charge-1',
    __typename: 'CommonCharge',
    minEventDate: '2024-01-01',
    minDebitDate: null,
    minDocumentsDate: null,
    maxDebitDate: null,
    maxEventDate: '2024-01-01',
    maxDocumentsDate: null,
    totalAmount: { raw: -100, currency: 'ILS' },
    vat: { raw: -15 },
    counterparty: { __typename: 'TaxCategory', id: 'tc-1', name: 'Rent' },
    userDescription: null,
    tags: [],
    taxCategory: { id: 'tc-2', name: 'Expenses' },
    metadata: {
      transactionsCount: 1,
      documentsCount: 0,
      ledgerCount: 0,
      miscExpensesCount: 0,
      depreciationRecordsCount: 0,
    },
    accountantApproval: 'UNAPPROVED',
    validationData: { missingInfo: [] },
    ...overrides,
  } as unknown as ChargeForChargesTableFieldsFragment;
}

describe('convertChargeFragmentToTableRow', () => {
  it('keeps __typename on the counterparty', () => {
    const row = convertChargeFragmentToTableRow(makeCharge());
    expect(row.counterparty?.counterparty).toEqual({
      __typename: 'TaxCategory',
      id: 'tc-1',
      name: 'Rent',
    });
  });

  it('keeps __typename on every counterparty of a foreign securities charge', () => {
    const row = convertChargeFragmentToTableRow(
      makeCharge({
        __typename: 'ForeignSecuritiesCharge',
        counterparty: null,
        counterparties: [
          { __typename: 'LtdFinancialEntity', id: 's-1', name: 'A' },
          { __typename: 'TaxCategory', id: 's-2', name: 'B' },
        ],
      }),
    );
    expect(row.counterparty?.counterparties).toEqual([
      { __typename: 'LtdFinancialEntity', id: 's-1', name: 'A' },
      { __typename: 'TaxCategory', id: 's-2', name: 'B' },
    ]);
  });

  it('shows the counterparty of a trip charge that has one, and asks for none when it has not', () => {
    const paidByEmployee = convertChargeFragmentToTableRow(
      makeCharge({
        __typename: 'BusinessTripCharge',
        counterparty: { __typename: 'LtdFinancialEntity', id: 'e-1', name: 'Dana Example' },
      }),
    );
    expect(paidByEmployee.counterparty?.counterparty?.name).toBe('Dana Example');

    const severalPaid = convertChargeFragmentToTableRow(
      makeCharge({ __typename: 'BusinessTripCharge', counterparty: null }),
    );
    expect(severalPaid.counterparty).toBeUndefined();
  });
});
