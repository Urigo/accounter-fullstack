import { z } from 'zod';

/**
 * Outgoing foreign-currency transfer orders ("סטטוס העברות מט"ח וסח"ח"), as returned by
 * `foreign-trade/v3/transfersStatus`: one row per transfer the account holder sent abroad.
 *
 * Unlike the account statement (`foreign-currency/transactions`), which only carries the
 * free-text reference typed when the transfer was sent, these rows name the beneficiary.
 * The full order (beneficiary address, bank, IBAN, payment details) is per order, from
 * `foreign-trade/v3/orders/{orderNumber}` — see `hapoalim-foreign-transfer-order-schema.ts`.
 *
 * Pages are linked through `metadata.links.next`, which carries the next `offset`.
 */

const MetadataMessageSchema = z
  .object({
    messageDescription: z.string(),
    messageCode: z.number().int(),
    severity: z.string(),
  })
  .strict();

const MessageSchema = z
  .object({
    messageCode: z.number().int(),
    messageTypeCode: z.string(),
    screenCommentText: z.string(),
  })
  .strict();

export const HapoalimForeignTransferOrderSummarySchema = z
  .object({
    trailersCounter: z.number().int(),
    /** The order's number within the account; addresses the order details endpoint */
    orderNumber: z.number().int(),
    beneficiaryEnglishName: z.string(),
    /** Free text typed when the transfer was sent; the statement row shows its start */
    referenceNumber: z.string(),
    eventAmount: z.number(),
    /** `system;bank;currency;` codes, e.g. `320;12;19;` */
    currencyCodeCatenatedKey: z.string(),
    currencyLongDescription: z.string(),
    currencySwiftCode: z.string().length(3),
    /** yyyyMMdd */
    lastUpdatingDate: z.number().int(),
    /** HHmmss */
    lastUpdatingTime: z.number().int(),
    /** `06` = executed */
    foreignTradeEventStatusCode: z.string(),
    foreignTradeEventStatusDesc: z.string(),
    eventDisplaySwitch: z.number().int(),
    updateIndication: z.number().int(),
    eventCopySwitch: z.number().int(),
    eventDeleteSwitch: z.number().int(),
    foreignTradeEventTypeCode: z.string().nullable(),
    foreignTradeEventDesc: z.string().nullable(),
    foreignTradeStepCatenatedKey: z.string().nullable(),
    foreignTradeEventStepDesc: z.string().nullable(),
    formattedLastUpdatingDateTime: z.string(),
    foreignTradeDeletedEventStatusDisplaySwitch: z.number().int(),
    foreignTradeTransferEssenceDescription: z.string(),
    inquiriesCounter: z.number().int(),
    /** The beneficiary bank's SWIFT (BIC) prefix */
    foreignTradeBankId: z.string(),
    displayCancellationReasonDescription: z.string().nullable(),
    uetrSwitch: z.number().int(),
    status_DPT: z.string(),
  })
  .strict();

export const HapoalimForeignTransferOrdersSchema = z
  .object({
    metadata: z
      .object({
        messages: z.array(MetadataMessageSchema),
        links: z
          .object({
            next: z.string().optional(),
          })
          .strict(),
      })
      .strict(),
    transfersStatus: z.array(HapoalimForeignTransferOrderSummarySchema),
    messages: z.array(MessageSchema),
  })
  .strict();

export type HapoalimForeignTransferOrders = z.infer<typeof HapoalimForeignTransferOrdersSchema>;
export type HapoalimForeignTransferOrderSummary = z.infer<
  typeof HapoalimForeignTransferOrderSummarySchema
>;
