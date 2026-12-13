import { z } from 'zod';

/**
 * The fields of a Poalim outgoing transfer orders list that the upload relies on. The scraper
 * checks the full shape against the bank's schema; this guards what reaches the server.
 */
const TransferOrderSummarySchema = z
  .object({
    orderNumber: z.number().int(),
    beneficiaryEnglishName: z.string(),
    referenceNumber: z.string(),
    eventAmount: z.number(),
    currencySwiftCode: z.string().length(3),
    foreignTradeEventStatusCode: z.string(),
  })
  .loose();

export const PoalimTransferOrdersPayloadSchema = z
  .object({
    transfersStatus: z.array(TransferOrderSummarySchema),
  })
  .loose();
