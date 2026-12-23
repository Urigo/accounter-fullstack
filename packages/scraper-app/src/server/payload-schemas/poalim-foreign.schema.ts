import { z } from 'zod';

/**
 * The fields of a Poalim foreign currency statement (business or personal view) that the upload
 * relies on: a loose copy of the scraper's core schema (`HapoalimForeignTransactionsCoreSchema`),
 * kept in step with it. The fields the server requires are required; the business-only fields and
 * the other uploaded fields may be missing or null. The scraper's strict schemas are what report a
 * change in the bank's response; this guards what reaches the server.
 */
const num = z.number();

const ForeignTransactionSchema = z.looseObject({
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
  metadata: z.looseObject({ attributes: z.record(z.string(), z.unknown()).nullish() }).nullish(),
  originalEventKey: num.nullish(),
  originalSystemId: num,
  rateFixingCode: num,
  rateFixingDescription: z.string().nullish(),
  rateFixingShortDescription: z.string(),
  referenceCatenatedNumber: num,
  referenceNumber: num,
  transactionType: z.string(),
  urlAddress: z.string().nullish(),
  validityDate: num,
  valueDate: num,
});

const BalancesAndLimitsItemSchema = z.looseObject({
  accountNumber: num.nullish(),
  bankNumber: num.nullish(),
  branchNumber: num.nullish(),
  currencyCode: num,
  currencySwiftCode: z.string().nullish(),
  transactions: z.array(ForeignTransactionSchema),
});

export const PoalimForeignPayloadSchema = z.looseObject({
  balancesAndLimitsDataList: z.array(BalancesAndLimitsItemSchema),
});
