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

const HapoalimForeignTransferOrderSummaryStrictSchema = z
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

/** The `transfersStatus` response: the strict schema (see `two-tier.ts`). */
export const HapoalimForeignTransferOrdersStrictSchema = z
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
    transfersStatus: z.array(HapoalimForeignTransferOrderSummaryStrictSchema),
    messages: z.array(MessageSchema),
  })
  .strict();

/**
 * The fields of an order row that the upload uses, checked; everything else is passed through as
 * sent (the whole row is also uploaded as JSON). The required ones are what the upload has always
 * required. The other uploaded fields may be null, but their keys must be there: the server
 * overwrites a stored order's status, purpose, bank and update time with what is uploaded, so a
 * key the bank renamed would null stored data. A missing key makes the list unusable.
 */
const HapoalimForeignTransferOrderSummaryCoreSchema = z.looseObject({
  orderNumber: z.number().int(),
  beneficiaryEnglishName: z.string(),
  referenceNumber: z.string(),
  eventAmount: z.number(),
  currencySwiftCode: z.string().length(3),
  /** `06` = executed: only those have details and a statement row */
  foreignTradeEventStatusCode: z.string(),
  foreignTradeEventStatusDesc: z.string().nullable(),
  foreignTradeTransferEssenceDescription: z.string().nullable(),
  foreignTradeBankId: z.string().nullable(),
  formattedLastUpdatingDateTime: z.string().nullable(),
});

/** The core schema of the `transfersStatus` response (see `two-tier.ts`). */
export const HapoalimForeignTransferOrdersCoreSchema = z.looseObject({
  transfersStatus: z.array(HapoalimForeignTransferOrderSummaryCoreSchema),
});

/** The orders as `getForeignTransferOrders` returns them: core fields typed, the rest as sent. */
export type HapoalimForeignTransferOrders = z.infer<typeof HapoalimForeignTransferOrdersCoreSchema>;
export type HapoalimForeignTransferOrderSummary = z.infer<
  typeof HapoalimForeignTransferOrderSummaryCoreSchema
>;
/** The orders when they passed the strict schema (`isValid: true`). */
export type HapoalimForeignTransferOrdersStrict = z.infer<
  typeof HapoalimForeignTransferOrdersStrictSchema
>;
export type HapoalimForeignTransferOrderSummaryStrict = z.infer<
  typeof HapoalimForeignTransferOrderSummaryStrictSchema
>;
