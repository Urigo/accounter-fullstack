import { describe, expect, it, vi } from 'vitest';
import type { ChargeRows_charges$data } from '../../__generated__/ChargeRows_charges.graphql.js';
import type { ChargeRowsDeferred_charge$data } from '../../__generated__/ChargeRowsDeferred_charge.graphql.js';
import type { ChargeRowsDiscussions_charge$data } from '../../__generated__/ChargeRowsDiscussions_charge.graphql.js';
import { toChargeRow, type ChargeRowHandlers } from '../charge-rows.js';

type ChargeData = ChargeRows_charges$data[number];

const handlers: ChargeRowHandlers = {
  onChange: vi.fn(),
  onSaved: vi.fn(),
  onChangeWithExpansion: vi.fn(),
  onDelete: vi.fn(),
};

function charge(overrides: Partial<ChargeData> = {}): ChargeData {
  return {
    __typename: 'CommonCharge',
    id: 'charge-1',
    accountantApproval: 'UNAPPROVED',
    minEventDate: '2025-01-02',
    minDebitDate: '2025-01-03',
    minDocumentsDate: null,
    maxEventDate: '2025-01-02',
    maxDebitDate: '2025-01-03',
    maxDocumentsDate: null,
    totalAmount: { raw: -117, currency: 'ILS' },
    vat: { raw: -17 },
    counterparty: { __typename: 'LtdFinancialEntity', id: 'business-1', name: 'Acme' },
    userDescription: '  Office chairs ',
    tags: [{ id: 'tag-1', name: 'Office', namePath: ['Expenses', 'Office'] }],
    taxCategory: { id: 'tax-1', name: 'Office expenses' },
    metadata: {
      transactionsCount: 1,
      documentsCount: 2,
      ledgerCount: 3,
      miscExpensesCount: 0,
      depreciationRecordsCount: 0,
    },
    validationData: { missingInfo: ['TAGS', 'DOCUMENTS'] },
    ' $fragmentType': 'ChargeRows_charges',
    ...overrides,
  } as ChargeData;
}

const deferred = {
  id: 'charge-1',
  metadata: { invalidLedger: 'DIFF' },
  missingInfoSuggestions: {
    description: ' Chairs ',
    tags: [{ id: 'tag-2', name: 'Furniture', namePath: null }],
  },
  ' $fragmentType': 'ChargeRowsDeferred_charge',
} as unknown as ChargeRowsDeferred_charge$data;

const discussions = (total: number, open: number) =>
  ({
    id: 'charge-1',
    discussionSummary: { total, open },
    ' $fragmentType': 'ChargeRowsDiscussions_charge',
  }) as unknown as ChargeRowsDiscussions_charge$data;

describe('toChargeRow', () => {
  it('gives every cell its props from the charge', () => {
    const row = toChargeRow(charge(), undefined, handlers);

    expect(row).toMatchObject({
      id: 'charge-1',
      type: 'CommonCharge',
      accountantApproval: 'UNAPPROVED',
      amount: { value: -117, currency: 'ILS', shouldValidate: false, isValid: undefined },
      vat: { value: -17, currency: 'ILS', amountValue: -117, missingInfo: false },
      counterparty: {
        counterparty: { __typename: 'LtdFinancialEntity', id: 'business-1', name: 'Acme' },
        counterparties: undefined,
        isMissing: false,
      },
      description: { chargeId: 'charge-1', value: 'Office chairs', isMissing: false },
      tags: {
        tags: [{ id: 'tag-1', name: 'Office', namePath: ['Expenses', 'Office'] }],
        isMissing: true,
      },
      taxCategory: { taxCategory: { id: 'tax-1', name: 'Office expenses' }, isMissing: false },
      businessTrip: undefined,
      moreInfo: {
        isTransactionsMissing: false,
        isDocumentsMissing: true,
        info: { transactionsCount: 1, documentsCount: 2, ledgerCount: 3 },
      },
    });
    expect(row.onChange).toBe(handlers.onChange);
    expect(row.onDelete).toBe(handlers.onDelete);
  });

  it('passes the general fees tax category of a charge of fees alone to the counterparty cell', () => {
    expect(toChargeRow(charge(), deferred, handlers).counterparty?.generalFees).toBeUndefined();
    const feesOnly = {
      ...deferred,
      generalFeesSuggestion: { taxCategory: { id: 'tc-fees', name: 'General Fee' } },
    } as unknown as ChargeRowsDeferred_charge$data;
    expect(toChargeRow(charge(), feesOnly, handlers).counterparty?.generalFees).toEqual({
      id: 'tc-fees',
      name: 'General Fee',
    });
  });

  it('shows no suggestion and no ledger verdict until the deferred part arrives', () => {
    const before = toChargeRow(charge(), undefined, handlers);
    expect(before.description.suggestedDescription).toBeUndefined();
    expect(before.tags.suggestedTags).toEqual([]);
    expect(before.moreInfo.info?.invalidLedger).toBeUndefined();

    const after = toChargeRow(charge(), deferred, handlers);
    expect(after.description.suggestedDescription).toBe('Chairs');
    expect(after.tags.suggestedTags).toEqual([
      { id: 'tag-2', name: 'Furniture', namePath: undefined },
    ]);
    expect(after.moreInfo.info?.invalidLedger).toBe('DIFF');
  });

  it('shows no discussion counter until its part arrives, and then the counts', () => {
    const before = toChargeRow(charge(), deferred, handlers);
    expect(before.moreInfo.discussions).toBeUndefined();

    // The counter is a part of its own: it does not wait for the ledger and suggestions part.
    const withCounter = toChargeRow(charge(), undefined, handlers, discussions(3, 2));
    expect(withCounter.moreInfo.discussions).toEqual({ total: 3, open: 2 });
    expect(withCounter.moreInfo.info?.invalidLedger).toBeUndefined();

    const quiet = toChargeRow(charge(), deferred, handlers, discussions(1, 0));
    expect(quiet.moreInfo.discussions).toEqual({ total: 1, open: 0 });
  });

  it('validates the amount of a credit card charge only', () => {
    const row = toChargeRow(
      charge({ __typename: 'CreditcardBankCharge', validCreditCardAmount: false } as never),
      undefined,
      handlers,
    );
    expect(row.amount).toMatchObject({ shouldValidate: true, isValid: false });
  });

  it('lists the candidates of a securities charge and the trip of a business trip charge', () => {
    const securities = toChargeRow(
      charge({
        __typename: 'ForeignSecuritiesCharge',
        counterparty: null,
        counterparties: [
          { __typename: 'LtdFinancialEntity', id: 'broker-1', name: 'Broker A' },
          { __typename: 'LtdFinancialEntity', id: 'broker-2', name: 'Broker B' },
        ],
      } as never),
      undefined,
      handlers,
    );
    expect(securities.counterparty?.counterparty).toBeUndefined();
    expect(securities.counterparty?.counterparties?.map(entity => entity.name)).toEqual([
      'Broker A',
      'Broker B',
    ]);

    const trip = toChargeRow(
      charge({
        __typename: 'BusinessTripCharge',
        businessTrip: { id: 'trip-1', name: 'Berlin' },
      } as never),
      undefined,
      handlers,
    );
    expect(trip.businessTrip).toEqual({ id: 'trip-1', name: 'Berlin' });
  });

  it('shows the counterparty of a trip charge that has one, and asks for none when it has not', () => {
    const paidByEmployee = toChargeRow(
      charge({
        __typename: 'BusinessTripCharge',
        counterparty: { __typename: 'LtdFinancialEntity', id: 'employee-1', name: 'Dana Example' },
      } as never),
      undefined,
      handlers,
    );
    expect(paidByEmployee.counterparty?.counterparty?.name).toBe('Dana Example');

    const severalPaid = toChargeRow(
      charge({ __typename: 'BusinessTripCharge', counterparty: null } as never),
      undefined,
      handlers,
    );
    expect(severalPaid.counterparty).toBeUndefined();
  });

  it('leaves out the cells a charge type has no use for', () => {
    const row = toChargeRow(charge({ __typename: 'InternalTransferCharge' }), undefined, handlers);
    // The shared rules of the charges table decide which types have these.
    expect(row.vat).toBeUndefined();
    expect(row.counterparty).toBeUndefined();
    expect(row.taxCategory).toBeUndefined();
    expect(row.bankDeposit).toBeUndefined();
  });

  it("gives a bank deposit charge its deposit, or none while it isn't assigned to one", () => {
    const assigned = toChargeRow(
      charge({ __typename: 'BankDepositCharge', deposit: { id: 'deposit-1', name: 'Savings' } }),
      undefined,
      handlers,
    );
    expect(assigned.bankDeposit).toEqual({ deposit: { id: 'deposit-1', name: 'Savings' } });

    // Unassigned: the row still has the cell, which shows the warning.
    const unassigned = toChargeRow(
      charge({ __typename: 'BankDepositCharge', deposit: null }),
      undefined,
      handlers,
    );
    expect(unassigned.bankDeposit).toEqual({ deposit: undefined });
  });
});
