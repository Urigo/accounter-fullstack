import { describe, expect, it } from 'vitest';
import { HapoalimForeignTransactionsBusinessStrictSchema } from '../hapoalim-foreign-transactions-business-schema.js';
import { HapoalimForeignTransactionsCoreSchema } from '../hapoalim-foreign-transactions-schema.js';
import { validateTwoTier } from '../two-tier.js';

const validate = (raw: unknown) =>
  validateTwoTier(
    raw,
    HapoalimForeignTransactionsBusinessStrictSchema,
    HapoalimForeignTransactionsCoreSchema,
  );

// Synthetic fixtures only — never lifted from a real bank capture.
const transaction = {
  accountName: null,
  activityDescription: 'Placeholder transfer',
  activityTypeCode: 1,
  comments: null,
  commentExistenceSwitch: 0,
  contraAccountFieldNameLable: null,
  contraAccountNumber: 0,
  contraBankNumber: 0,
  contraBranchNumber: 0,
  contraCurrencyCode: 19,
  currencyLongDescription: 'Placeholder dollar',
  currencyRate: 3.5,
  currencySwiftCode: 'USD',
  currentBalance: 1000,
  dataGroupCode: 0,
  displayCreditAccountDetails: 0,
  eventActivityTypeCode: 1,
  eventAmount: 100,
  eventDetails: null,
  eventNumber: 1,
  executingDate: 20_260_101,
  expendedExecutingDate: '20260101',
  formattedExecutingDate: '2026-01-01T00:00:00.000Z',
  formattedValueDate: '2026-01-01T00:00:00.000Z',
  originalEventKey: 0,
  originalSystemId: 1,
  rateFixingCode: 0,
  rateFixingDescription: 'Placeholder',
  rateFixingShortDescription: 'Placeholder',
  recordSerialNumber: 1,
  referenceCatenatedNumber: 0,
  referenceNumber: 10_000,
  transactionType: 'REGULAR',
  urlAddress: null,
  validityDate: 20_260_101,
  valueDate: 20_260_101,
};

const currency = (transactions: unknown[]) => ({
  accountNumber: 100_000,
  bankNumber: 12,
  branchNumber: 600,
  creditLimits: [],
  currencyCode: 19,
  currencyLongDescription: 'Placeholder dollar',
  currencyShortedDescription: 'USD',
  currencySwiftCode: 'USD',
  currencySwiftDescription: 'USD',
  currentAccountLimitsAmount: 0,
  currentBalance: 0,
  currentBalanceExchangeRateWayDescription: null,
  currentBalanceExchangeRateWayCode: 0,
  detailedAccountTypeCode: 142,
  detailedAccountTypeShortedDescription: 'Placeholder',
  formattedLastEventDate: null,
  formattedRetrievalMaxDate: null,
  formattedRetrievalMinDate: null,
  lastBalance: 0,
  lastBalanceExchangeRateWayCode: 0,
  lastEventDate: 0,
  messages: null,
  numItemsPerPage: 100,
  outputArrayRecordSum3: 0,
  outputArrayRecordSum4: 0,
  pendingBalance: 0,
  rateExerciseDescription: null,
  rateRealizationCode: 0,
  retrievalMaxDate: 20_260_131,
  retrievalMinDate: 20_250_101,
  revaluatedCurrentBalance: [],
  transactionResultCode: 0,
  transactions,
  withdrawalBalance: 0,
});

const statement = (currencies: unknown[]) => ({
  balancesAndLimitsDataList: currencies,
  balancesAndTransactionsCurrencyCombo: { currencyCode: null },
  currancyBalanceData: null,
  currencyCode: null,
  detailedAccountTypeCode: null,
  displayedRevaluationCurrencyCode: 0,
  foreignCurrencyBalancesData: null,
  formattedValidityDate: null,
  messages: null,
  outputArrayRecordSum2: 0,
  pdfUrl: null,
  rateFixingDescription: null,
  validityDate: 0,
});

describe('foreign transactions: two tiers', () => {
  it('is valid with no errors for a full statement', () => {
    const raw = statement([currency([transaction])]);

    expect(validate(raw)).toEqual({ data: raw, isValid: true, errors: null });
  });

  it('keeps a statement with a new field and a new currency code, naming both', () => {
    const raw = statement([currency([{ ...transaction, contraCurrencyCode: 999, newField: 1 }])]);

    const result = validate(raw);

    expect(result.data).toEqual(raw);
    expect(result.isValid).toBe(false);
    expect(result.errors).toEqual([
      'balancesAndLimitsDataList[0].transactions[0].contraCurrencyCode: Invalid input (got 999)',
      'balancesAndLimitsDataList[0].transactions[0].newField: unrecognized key',
    ]);
  });

  it('names a filled balance and date without their values', () => {
    const raw = statement([
      { ...currency([transaction]), currentBalance: 4321.5, lastEventDate: 20_261_211 },
    ]);

    const result = validate(raw);

    expect(result.data).toEqual(raw);
    expect(result.errors).toEqual([
      'balancesAndLimitsDataList[0].currentBalance: Invalid input: expected 0',
      'balancesAndLimitsDataList[0].lastEventDate: Invalid input: expected 0',
    ]);
  });

  it('keeps a personal-style row, which lacks the business-only fields', () => {
    const {
      accountName: _a,
      comments: _b,
      commentExistenceSwitch: _c,
      contraAccountFieldNameLable: _d,
      contraAccountNumber: _e,
      contraBankNumber: _f,
      contraBranchNumber: _g,
      dataGroupCode: _h,
      originalEventKey: _i,
      ...personalRow
    } = transaction;
    const raw = { balancesAndLimitsDataList: [{ currencyCode: 19, transactions: [personalRow] }] };

    const result = validateTwoTier(
      raw,
      HapoalimForeignTransactionsCoreSchema,
      HapoalimForeignTransactionsCoreSchema,
    );

    expect(result).toEqual({ data: raw, isValid: true, errors: null });
  });

  it('has no data when one currency cannot be read: never a partial statement', () => {
    const { eventNumber: _omitted, ...withoutEventNumber } = transaction;

    const result = validate(
      statement([currency([transaction]), { ...currency([withoutEventNumber]), currencyCode: 27 }]),
    );

    expect(result.data).toBeNull();
    expect(result.isValid).toBe(false);
    expect(result.errors).toContain(
      'balancesAndLimitsDataList[1].transactions[0].eventNumber: Invalid input: expected number, received undefined',
    );
  });
});
