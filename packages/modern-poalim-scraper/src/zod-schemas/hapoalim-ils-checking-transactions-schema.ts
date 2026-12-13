import { z } from 'zod';

const MessageVariantA = z
  .object({
    messageCode: z.union([z.literal(11_040), z.literal(1_260_003), z.literal(1_260_011)]),
    messageDescription: z.string(),
    messagePurposeCategoryCode: z.literal('1'),
    severity: z.literal('I'),
  })
  .strict();

const MessageVariantB = z
  .object({
    messageCode: z.literal(51),
    messageDescription: z.literal(''),
    severity: z.literal('I'),
  })
  .strict();

const MetadataSchema = z
  .object({
    links: z.object({}).strict(),
    messages: z.array(z.union([MessageVariantA, MessageVariantB])),
  })
  .strict();

const BeneficiaryDetailsDataSchema = z
  .object({
    messageDetail: z.string().nullable(),
    messageHeadline: z.string().nullable(),
    partyHeadline: z.string().nullable(),
    partyName: z.string().nullable(),
    recordNumber: z.number(),
    tableNumber: z.number(),
    beneficiaryDetails: z.string().nullable(),
  })
  .strict();

const TransactionSchema = z
  .object({
    activityDescription: z.string(),
    activityDescriptionIncludeValueDate: z.string().nullable(),
    activityTypeCode: z.number(),
    beneficiaryDetailsData: z.union([BeneficiaryDetailsDataSchema, z.null()]),
    comment: z.string().nullable(),
    commentExistenceSwitch: z.literal(0),
    contraAccountNumber: z.number(),
    contraAccountTypeCode: z.number(),
    contraBankNumber: z.number(),
    contraBranchNumber: z.number(),
    currentBalance: z.number(),
    dataGroupCode: z.number(),
    details: z.string().nullable(),
    differentDateIndication: z.string(),
    englishActionDesc: z.string().nullable(),
    eventActivityTypeCode: z.union([z.literal(1), z.literal(2)]),
    eventAmount: z.number(),
    eventDate: z.number(),
    eventId: z.number().int(),
    executingBranchNumber: z.number(),
    expandedEventDate: z.string(),
    fieldDescDisplaySwitch: z.union([z.literal(0), z.literal(1)]),
    formattedEventDate: z.string(),
    formattedOriginalEventCreateDate: z.null(),
    formattedValueDate: z.string(),
    internalLinkCode: z.number().int(),
    marketingOfferContext: z.literal(0),
    offerActivityContext: z.string().nullable(),
    originalEventCreateDate: z.number(),
    pfmDetails: z.string().nullable(),
    recordNumber: z.number(),
    referenceCatenatedNumber: z.number(),
    referenceNumber: z.number(),
    rejectedDataEventPertainingIndication: z.string(),
    serialNumber: z.number(),
    tableNumber: z.number(),
    textCode: z.number(),
    transactionType: z.union([z.literal('REGULAR'), z.literal('TODAY'), z.literal('FUTURE')]),
    valueDate: z.number(),
    displayCreditAccountDetails: z.union([z.literal(0), z.literal(1)]),
    displayRTGSIncomingTrsDetails: z.union([z.literal(0), z.literal(1)]),
    formattedEventAmount: z.string(),
    formattedCurrentBalance: z.string(),
  })
  .strict();

const RetrievalTransactionDataSchema = z
  .object({
    accountNumber: z.number(),
    balanceAmountDisplayIndication: z.literal('Y'),
    bankNumber: z.literal(12),
    branchNumber: z.number(),
    eventCounter: z.number(),
    formattedRetrievalEndDate: z.string(),
    formattedRetrievalMaxDate: z.string(),
    formattedRetrievalMinDate: z.string(),
    formattedRetrievalStartDate: z.string(),
    joinPfm: z.union([z.literal(false), z.literal(true)]),
    retrievalEndDate: z.number(),
    retrievalMaxDate: z.number(),
    retrievalMinDate: z.number(),
    retrievalStartDate: z.number(),
  })
  .strict();

/**
 * The `current-account/transactions` response: the strict schema (see `two-tier.ts`), every field
 * the bank sends with its exact type.
 */
export const HapoalimILSTransactionsStrictSchema = z
  .object({
    comments: z.array(z.string()),
    message: z.array(z.string()),
    metadata: MetadataSchema.optional(),
    numItemsPerPage: z.number(),
    pdfUrl: z.string(),
    retrievalTransactionData: RetrievalTransactionDataSchema,
    transactions: z.array(TransactionSchema),
  })
  .strict();

const num = z.number();

/**
 * The fields of a transaction that the upload uses, checked; everything else is passed through as
 * sent. A field the server requires is required here; the other uploaded fields may be missing or
 * null. Closed sets of codes are plain numbers here: a new code is a change to report, not a
 * reason to lose the statement. Numbers are no stricter than in the strict schema. `transactionType` stays a closed set: the upload leaves out
 * `TODAY` and `FUTURE` rows, and an unknown type could be a pending row.
 */
const TransactionCoreSchema = z.looseObject({
  activityDescription: z.string(),
  activityDescriptionIncludeValueDate: z.string().nullish(),
  activityTypeCode: num,
  beneficiaryDetailsData: z
    .looseObject({
      messageDetail: z.string().nullish(),
      messageHeadline: z.string().nullish(),
      partyHeadline: z.string().nullish(),
      partyName: z.string().nullish(),
      recordNumber: num.nullish(),
      tableNumber: num.nullish(),
    })
    .nullish(),
  comment: z.string().nullish(),
  commentExistenceSwitch: num,
  contraAccountNumber: num,
  contraAccountTypeCode: num,
  contraBankNumber: num,
  contraBranchNumber: num,
  currentBalance: z.number(),
  dataGroupCode: num,
  details: z.string().nullish(),
  differentDateIndication: z.string(),
  englishActionDesc: z.string().nullish(),
  eventActivityTypeCode: num,
  eventAmount: z.number(),
  eventDate: num,
  eventId: num.int(),
  executingBranchNumber: num,
  expandedEventDate: z.string(),
  fieldDescDisplaySwitch: num,
  formattedEventDate: z.string(),
  formattedOriginalEventCreateDate: z.string().nullish(),
  formattedValueDate: z.string().nullish(),
  internalLinkCode: num.int(),
  marketingOfferContext: num,
  offerActivityContext: z.string().nullish(),
  originalEventCreateDate: num,
  pfmDetails: z.string().nullish(),
  recordNumber: num,
  referenceCatenatedNumber: num,
  referenceNumber: num,
  rejectedDataEventPertainingIndication: z.string().nullish(),
  serialNumber: num,
  tableNumber: num,
  textCode: num,
  transactionType: z.enum(['REGULAR', 'TODAY', 'FUTURE']),
  valueDate: num,
});

/** The core schema of the `current-account/transactions` response (see `two-tier.ts`). */
export const HapoalimILSTransactionsCoreSchema = z.looseObject({
  retrievalTransactionData: z.looseObject({
    accountNumber: num,
    branchNumber: num,
    bankNumber: num,
  }),
  transactions: z.array(TransactionCoreSchema),
});

/** The ILS statement as `getILSTransactions` returns it: core fields typed, the rest as sent. */
export type HapoalimILSTransactions = z.infer<typeof HapoalimILSTransactionsCoreSchema>;
/** The ILS statement when it passed the strict schema (`isValid: true`). */
export type HapoalimILSTransactionsStrict = z.infer<typeof HapoalimILSTransactionsStrictSchema>;
