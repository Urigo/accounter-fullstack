import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Injector } from 'graphql-modules';
import { ChargeTypeEnum } from '../../../shared/enums.js';
import {
  isTransactionBaseCharge,
  mayBeDocumentCandidate,
  mayBeTransactionCandidate,
} from '../helpers/awaiting-match-queue.helper.js';

const { getChargeTypeMock } = vi.hoisted(() => ({ getChargeTypeMock: vi.fn() }));
vi.mock('../../charges/helpers/charge-type.js', () => ({ getChargeType: getChargeTypeMock }));

const { filterMatchableCharges } = await import('../helpers/matchable-charges.helper.js');

const injector = {} as Injector;
const charge = (id: string) => ({ id }) as never as { id: string } & Parameters<
  typeof filterMatchableCharges
>[0][number];

describe('filterMatchableCharges', () => {
  beforeEach(() => {
    getChargeTypeMock.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('keeps common and business-trip charges, in order', async () => {
    const types: Record<string, ChargeTypeEnum> = {
      a: ChargeTypeEnum.Common,
      b: ChargeTypeEnum.CreditcardBankCharge,
      c: ChargeTypeEnum.BusinessTrip,
      d: ChargeTypeEnum.BankDeposit,
      e: ChargeTypeEnum.ForeignSecurities,
      f: ChargeTypeEnum.InternalTransfer,
      g: ChargeTypeEnum.Salary,
      h: ChargeTypeEnum.Conversion,
    };
    getChargeTypeMock.mockImplementation(async ({ id }: { id: string }) => types[id]);

    const kept = await filterMatchableCharges(Object.keys(types).map(charge), injector);

    expect(kept.map(({ id }) => id)).toEqual(['a', 'c']);
  });

  it('keeps a charge whose type cannot be told', async () => {
    getChargeTypeMock.mockRejectedValue(new Error('no admin context'));

    const kept = await filterMatchableCharges([charge('a')], injector);

    expect(kept.map(({ id }) => id)).toEqual(['a']);
  });
});

describe('candidates by counts', () => {
  const counts = (
    transactions: number,
    documents: number,
    { invoices = 0, receipts = 0 }: { invoices?: number; receipts?: number } = {},
  ) => ({
    transactions_count: transactions ? String(transactions) : null,
    documents_count: documents ? String(documents) : null,
    invoices_count: invoices ? String(invoices) : null,
    receipts_count: receipts ? String(receipts) : null,
  });

  it('takes documents with no transactions as the document side', () => {
    expect(mayBeDocumentCandidate(counts(0, 1, { invoices: 1 }))).toBe(true);
    // A proforma, or a file not processed yet: the classifier decides once it is loaded
    expect(mayBeDocumentCandidate(counts(0, 1))).toBe(true);
    expect(mayBeDocumentCandidate(counts(1, 1, { invoices: 1 }))).toBe(false);
    expect(mayBeDocumentCandidate(counts(0, 0))).toBe(false);
  });

  it('takes transactions with no receipt as the transaction side', () => {
    expect(mayBeTransactionCandidate(counts(1, 0))).toBe(true);
    // Still a candidate for the receipt that settles its invoice
    expect(mayBeTransactionCandidate(counts(1, 1, { invoices: 1 }))).toBe(true);
    expect(mayBeTransactionCandidate(counts(1, 1, { receipts: 1 }))).toBe(false);
    expect(mayBeTransactionCandidate(counts(0, 1, { invoices: 1 }))).toBe(false);
  });

  it('queues only a transaction charge that waits for its first document', () => {
    expect(isTransactionBaseCharge(counts(1, 0))).toBe(true);
    expect(isTransactionBaseCharge(counts(1, 1, { invoices: 1 }))).toBe(false);
    expect(isTransactionBaseCharge({ ...counts(1, 1), documents_proforma_amount: 100 })).toBe(
      false,
    );
    expect(isTransactionBaseCharge({ ...counts(1, 0), documents_optional_flag: true })).toBe(false);
    expect(isTransactionBaseCharge({ ...counts(1, 0), no_invoices_required: true })).toBe(false);
  });
});
