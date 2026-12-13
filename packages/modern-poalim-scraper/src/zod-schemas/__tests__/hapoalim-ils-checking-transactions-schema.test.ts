import { describe, expect, it } from 'vitest';
import {
  HapoalimILSTransactionsCoreSchema,
  HapoalimILSTransactionsStrictSchema,
} from '../hapoalim-ils-checking-transactions-schema.js';
import { validateTwoTier } from '../two-tier.js';

const validate = (raw: unknown) =>
  validateTwoTier(raw, HapoalimILSTransactionsStrictSchema, HapoalimILSTransactionsCoreSchema);

// Synthetic fixtures only — never lifted from a real bank capture.
const transaction = {
  activityDescription: 'Placeholder transfer',
  activityDescriptionIncludeValueDate: null,
  activityTypeCode: 1,
  beneficiaryDetailsData: null,
  comment: null,
  commentExistenceSwitch: 0,
  contraAccountNumber: 0,
  contraAccountTypeCode: 0,
  contraBankNumber: 0,
  contraBranchNumber: 0,
  currentBalance: 5000,
  dataGroupCode: 0,
  details: null,
  differentDateIndication: 'N',
  englishActionDesc: null,
  eventActivityTypeCode: 1,
  eventAmount: 1000,
  eventDate: 20_260_101,
  eventId: 1,
  executingBranchNumber: 600,
  expandedEventDate: '20260101',
  fieldDescDisplaySwitch: 0,
  formattedEventDate: '2026-01-01T00:00:00.000Z',
  formattedOriginalEventCreateDate: null,
  formattedValueDate: '2026-01-01T00:00:00.000Z',
  internalLinkCode: 0,
  marketingOfferContext: 0,
  offerActivityContext: null,
  originalEventCreateDate: 0,
  pfmDetails: null,
  recordNumber: 1,
  referenceCatenatedNumber: 0,
  referenceNumber: 10_000,
  rejectedDataEventPertainingIndication: 'N',
  serialNumber: 1,
  tableNumber: 1,
  textCode: 1,
  transactionType: 'REGULAR',
  valueDate: 20_260_101,
  displayCreditAccountDetails: 0,
  displayRTGSIncomingTrsDetails: 0,
  formattedEventAmount: '1,000.00',
  formattedCurrentBalance: '5,000.00',
};

const statement = (transactions: unknown[]) => ({
  comments: [],
  message: [],
  numItemsPerPage: 200,
  pdfUrl: '',
  retrievalTransactionData: {
    accountNumber: 100_000,
    balanceAmountDisplayIndication: 'Y',
    bankNumber: 12,
    branchNumber: 600,
    eventCounter: transactions.length,
    formattedRetrievalEndDate: '2026-01-31T00:00:00.000Z',
    formattedRetrievalMaxDate: '2026-01-31T00:00:00.000Z',
    formattedRetrievalMinDate: '2025-01-01T00:00:00.000Z',
    formattedRetrievalStartDate: '2026-01-01T00:00:00.000Z',
    joinPfm: false,
    retrievalEndDate: 20_260_131,
    retrievalMaxDate: 20_260_131,
    retrievalMinDate: 20_250_101,
    retrievalStartDate: 20_260_101,
  },
  transactions,
});

describe('ILS transactions: two tiers', () => {
  it('is valid with no errors for a full statement', () => {
    const raw = statement([transaction]);

    expect(validate(raw)).toEqual({ data: raw, isValid: true, errors: null });
  });

  it('keeps a statement with a new field and a new code, naming every change', () => {
    const raw = statement([
      transaction,
      { ...transaction, serialNumber: 2, newField: 'x', commentExistenceSwitch: 1 },
      { ...transaction, serialNumber: 3, newField: 'x' },
    ]);

    const result = validate(raw);

    expect(result.data).toEqual(raw);
    expect(result.isValid).toBe(false);
    // how repeated lines collapse is `two-tier.ts`'s business: only check that both are named
    expect(result.errors).toEqual([
      'transactions[1].commentExistenceSwitch: Invalid input: expected 0 (got 1)',
      expect.stringMatching(/^transactions\[[^\]]+\]\.newField: unrecognized key \(×2\)$/),
    ]);
  });

  it('keeps a statement whose optional uploaded field is missing', () => {
    const { formattedValueDate: _omitted, ...withoutValueDate } = transaction;
    const raw = statement([withoutValueDate]);

    const result = validate(raw);

    expect(result.data).toEqual(raw);
    expect(result.isValid).toBe(false);
  });

  it('has no data when a field the server requires is missing: never a partial statement', () => {
    const { textCode: _omitted, ...withoutTextCode } = transaction;

    const result = validate(statement([transaction, withoutTextCode]));

    expect(result.data).toBeNull();
    expect(result.isValid).toBe(false);
    expect(result.errors).toContain(
      'transactions[1].textCode: Invalid input: expected number, received undefined',
    );
  });

  it('has no data for an unknown transaction type, which could be a pending row', () => {
    const result = validate(statement([{ ...transaction, transactionType: 'PENDING' }]));

    expect(result.data).toBeNull();
    expect(result.isValid).toBe(false);
  });
});
