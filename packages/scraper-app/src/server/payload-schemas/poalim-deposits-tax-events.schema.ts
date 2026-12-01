import { z } from 'zod';

/**
 * Asserts every field `poalimDepositTaxEventDetailVars` reads off one event's detail
 * (`getDepositsTaxEventDetail`). Kept loose like the rows: the scraper package's strict schema is
 * what flags a bank-side change.
 */
export const DepositTaxEventDetailSchema = z
  .object({
    referenceNumber: z.number().int(),
    valueDate: z.number().int(),
    formattedValueDate: z.string().nullable(),
    productId: z.string(),
    fullProductName: z.string().nullable(),
    exemptionTypeDescription: z.string().nullable(),
    payingBankNumber: z.number().int().nullable(),
    payingBranchNumber: z.number().int().nullable(),
    payingAccountNumber: z.number().int().nullable(),
    taxCalculationMethodDescription: z.string().nullable(),
    currencyShortedDescription: z.string().nullable(),
    eventAmount: z.number(),
    exchangeRate: z.number(),
    collectionMethodDescription: z.string().nullable(),
    fieldBlockTypeCode: z.number().int().nullable(),
    eventActions: z
      .array(
        z
          .object({
            eventDate: z.number().int(),
            taxEventAmount: z.number(),
            nisTaxEventAmount: z.number(),
            eventsTaxPercent: z.number(),
            collectedTaxAmount: z.number(),
            nisPaidTaxAmount: z.number(),
          })
          .loose(),
      )
      .default([]),
  })
  .loose();

/**
 * Asserts every field `poalimDepositTaxEventsVars` reads off
 * `savingsAndCurrentProductsTaxEvents[]`. Kept loose so an extra bank-side field
 * does not block an upload; the scraper package's strict schema is what flags it.
 *
 * `detail` is not part of the bank's list: the scraper attaches each event's detail
 * (`getDepositsTaxEventDetail`) when it could fetch it.
 */
const DepositTaxEventSchema = z
  .object({
    eventSerialNumber: z.number().int(),
    executingDate: z.number().int(),
    formattedExecutingDate: z.string().nullable(),
    actionTypeDescription: z.string(),
    shortProductName: z.string().nullable(),
    taxActionTypeDescription: z.string().nullable(),
    taxEventAmount: z.number(),
    debitCurrencyShortedDescription: z.string().nullable(),
    debitAmount: z.number(),
    crditAmount: z.number(),
    additionalInformationExistenceSwitch: z.number().int().nullable(),
    detail: DepositTaxEventDetailSchema.optional(),
  })
  .loose();

export const PoalimDepositsTaxEventsPayloadSchema = z
  .object({
    savingsAndCurrentProductsTaxEvents: z.array(DepositTaxEventSchema).default([]),
  })
  .loose();

export type PoalimDepositsTaxEventsPayload = z.infer<typeof PoalimDepositsTaxEventsPayloadSchema>;
export type PoalimDepositTaxEventDetailPayload = z.infer<typeof DepositTaxEventDetailSchema>;
