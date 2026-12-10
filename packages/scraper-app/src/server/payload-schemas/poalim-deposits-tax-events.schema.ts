import { z } from 'zod';

/**
 * Asserts every field `poalimDepositTaxEventsVars` reads off
 * `savingsAndCurrentProductsTaxEvents[]`: a loose copy of the scraper's core schema
 * (`HapoalimDepositsTaxCollectionCoreSchema`). The required fields are what the server requires;
 * the other uploaded ones may be missing or null. The scraper reports every other change in the
 * bank's response; this guards what reaches the server.
 */
const DepositTaxEventSchema = z.looseObject({
  eventSerialNumber: z.number().int(),
  executingDate: z.number().int(),
  actionTypeDescription: z.string(),
  taxEventAmount: z.number(),
  debitAmount: z.number(),
  crditAmount: z.number(),
  formattedExecutingDate: z.string().nullish(),
  shortProductName: z.string().nullish(),
  taxActionTypeDescription: z.string().nullish(),
  debitCurrencyShortedDescription: z.string().nullish(),
  additionalInformationExistenceSwitch: z.number().int().nullish(),
});

export const PoalimDepositsTaxEventsPayloadSchema = z.looseObject({
  savingsAndCurrentProductsTaxEvents: z.array(DepositTaxEventSchema).default([]),
});

export type PoalimDepositsTaxEventsPayload = z.infer<typeof PoalimDepositsTaxEventsPayloadSchema>;
