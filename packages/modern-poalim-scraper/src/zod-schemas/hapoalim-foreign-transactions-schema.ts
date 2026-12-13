import { z } from 'zod';

/**
 * The core schema (see `two-tier.ts`) of the `foreign-currency/transactions` response, one for
 * both of its strict schemas: the business view (`hapoalim-foreign-transactions-business-schema`)
 * and the personal one (`hapoalim-foreign-transactions-personal-schema`).
 *
 * It checks the fields the upload uses and passes everything else through as sent. A field the
 * server requires is required here; the other uploaded fields may be missing or null, including
 * those only the business view sends. Closed sets of codes are plain numbers here: a new code is a
 * change to report, not a reason to lose the statement. Numbers are no stricter than in the
 * strict schemas.
 *
 * The statement is one unit: a transaction, or a currency, that the core cannot read costs the
 * whole statement.
 */
const num = z.number();

const ForeignTransactionCoreSchema = z.looseObject({
  accountName: z.string().nullish(),
  activityDescription: z.string(),
  activityTypeCode: num,
  comments: z.string().nullish(),
  commentExistenceSwitch: num.nullish(),
  contraAccountFieldNameLable: z.string().nullish(),
  contraAccountNumber: num.nullish(),
  contraBankNumber: num.nullish(),
  contraBranchNumber: num.nullish(),
  contraCurrencyCode: num,
  currencyLongDescription: z.string(),
  currencyRate: num,
  currencySwiftCode: z.string(),
  currentBalance: num,
  dataGroupCode: num.nullish(),
  eventActivityTypeCode: num,
  eventAmount: num,
  eventDetails: z.string().nullish(),
  eventNumber: num,
  executingDate: num,
  formattedExecutingDate: z.string(),
  formattedValueDate: z.string().nullish(),
  /** Which of the row's fields the bank hides or disables; uploaded as JSON. */
  metadata: z.looseObject({ attributes: z.record(z.string(), z.unknown()).nullish() }).nullish(),
  originalEventKey: num.nullish(),
  originalSystemId: num,
  rateFixingCode: num,
  rateFixingDescription: z.string().nullish(),
  rateFixingShortDescription: z.string(),
  referenceCatenatedNumber: num,
  referenceNumber: num,
  /** `TODAY` and `FUTURE` rows are pending: the upload leaves them out. */
  transactionType: z.string(),
  urlAddress: z.string().nullish(),
  validityDate: num,
  valueDate: num,
});

const BalancesAndLimitsItemCoreSchema = z.looseObject({
  /** Only the business view names the account; the requested one is used otherwise. */
  accountNumber: num.nullish(),
  bankNumber: num.nullish(),
  branchNumber: num.nullish(),
  /** The bank's currency code; the upload maps it to a currency. */
  currencyCode: num,
  currencySwiftCode: z.string().nullish(),
  transactions: z.array(ForeignTransactionCoreSchema),
});

export const HapoalimForeignTransactionsCoreSchema = z.looseObject({
  balancesAndLimitsDataList: z.array(BalancesAndLimitsItemCoreSchema),
});

/**
 * The foreign currency statement as `getForeignTransactions` returns it, business or personal:
 * core fields typed, the rest as sent. `HapoalimForeignTransactionsBusiness` and
 * `HapoalimForeignTransactionsPersonal` are the statement when it passed the strict schema.
 */
export type HapoalimForeignTransactions = z.infer<typeof HapoalimForeignTransactionsCoreSchema>;
