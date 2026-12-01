import { z } from 'zod';
import { PoalimMessageSchema } from './hapoalim-deposits-tax-collection-schema.js';

/**
 * One action of a deposits tax event's detail. Every response seen so far has exactly one.
 *
 * `taxEventAmount` is the realized interest in the deposit currency (0 on a shekel deposit) and
 * `nisTaxEventAmount` the same in shekels (`taxEventAmount × exchangeRate` on a foreign one).
 */
const PoalimDepositTaxEventActionSchema = z.strictObject({
  eventDate: z.number().int(),
  formattedEventDate: z.string().nullable(),
  taxEventAmount: z.number(),
  nisTaxEventAmount: z.number(),
  eventsTaxPercent: z.number(),
  collectedTaxAmount: z.number(),
  nisPaidTaxAmount: z.number(),
});

/**
 * The detail of one deposits tax event, from Poalim's deposits tax-collection report
 * (`deposits-and-savings/taxCollection?view=savingsAndCurrentProducts&eventSerialNumber=…&executingDate=…`).
 *
 * It is keyed like the list row it details (account + executing date + daily serial) and adds what
 * the list lacks: the product (deposit) the event belongs to, the bank's reference, the principal
 * the interest was realized on (`eventAmount`, deposit currency), the deposit currency and
 * exchange rate, the interest in the deposit currency, and the tax rate, exemption and amounts
 * actually collected.
 */
export const HapoalimDepositsTaxEventDetailSchema = z.strictObject({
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
  eventActions: z.array(PoalimDepositTaxEventActionSchema).default([]),
  messages: z.array(PoalimMessageSchema).optional(),
});

export type HapoalimDepositsTaxEventDetail = z.infer<typeof HapoalimDepositsTaxEventDetailSchema>;
export type PoalimDepositTaxEventAction = z.infer<typeof PoalimDepositTaxEventActionSchema>;
