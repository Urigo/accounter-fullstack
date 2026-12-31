import { z } from 'zod';

/**
 * The fields of a Poalim SWIFT list that the upload relies on: a loose copy of the scraper's core
 * schema (`SwiftTransactionsCoreSchema`), kept in step with it. The scraper's strict schema is what
 * reports a change in the bank's response; this guards what reaches the server.
 */
const SwiftItemSchema = z.looseObject({
  startDate: z.number().int(),
  formattedStartDate: z.string().nullish(),
  swiftStatusCode: z.string(),
  swiftStatusDesc: z.string().nullish(),
  amount: z.number(),
  currencyCodeCatenatedKey: z.string(),
  currencyLongDescription: z.string().nullish(),
  chargePartyName: z.string(),
  referenceNumber: z.string(),
  transferCatenatedId: z.string(),
  dataOriginCode: z.number().int(),
  documentTypeCode: z.number().int(),
});

export const PoalimSwiftPayloadSchema = z.looseObject({
  swiftsList: z.array(SwiftItemSchema),
});
