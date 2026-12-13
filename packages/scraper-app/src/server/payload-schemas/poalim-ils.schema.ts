import { z } from 'zod';

/**
 * The fields of a Poalim ILS statement that the upload relies on: a loose copy of the scraper's
 * core schema (`HapoalimILSTransactionsCoreSchema`), kept in step with it. The fields the server
 * requires are required; the other uploaded fields may be missing or null. The scraper's strict
 * schema is what reports a change in the bank's response; this guards what reaches the server.
 */
const num = z.number();

const IlsTransactionSchema = z.looseObject({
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
  currentBalance: num,
  dataGroupCode: num,
  details: z.string().nullish(),
  differentDateIndication: z.string(),
  englishActionDesc: z.string().nullish(),
  eventActivityTypeCode: num,
  eventAmount: num,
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

export const PoalimIlsPayloadSchema = z.looseObject({
  transactions: z.array(IlsTransactionSchema),
  retrievalTransactionData: z.looseObject({
    accountNumber: num,
    branchNumber: num,
    bankNumber: num,
  }),
});

export type PoalimIlsPayload = z.infer<typeof PoalimIlsPayloadSchema>;
