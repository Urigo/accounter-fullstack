import { z } from 'zod';

/**
 * The fields of a Poalim outgoing transfer orders list that the upload relies on: a loose copy of
 * the scraper's core schema (`HapoalimForeignTransferOrdersCoreSchema`). The required fields are
 * what the server requires; the other uploaded ones may be null, but their keys must be there (the
 * server overwrites a stored order with them, so a renamed key would null stored data). The scraper
 * reports every other change in the bank's response; this guards what reaches the server.
 */
const TransferOrderSummarySchema = z.looseObject({
  orderNumber: z.number().int(),
  beneficiaryEnglishName: z.string(),
  referenceNumber: z.string(),
  eventAmount: z.number(),
  currencySwiftCode: z.string().length(3),
  foreignTradeEventStatusCode: z.string(),
  foreignTradeEventStatusDesc: z.string().nullable(),
  foreignTradeTransferEssenceDescription: z.string().nullable(),
  foreignTradeBankId: z.string().nullable(),
  formattedLastUpdatingDateTime: z.string().nullable(),
});

export const PoalimTransferOrdersPayloadSchema = z.looseObject({
  transfersStatus: z.array(TransferOrderSummarySchema),
});
