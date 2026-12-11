import { z } from 'zod';

/**
 * Asserts every field `poalimDepositTaxEventsVars` reads off
 * `savingsAndCurrentProductsTaxEvents[]`: a loose copy of the scraper's core schema
 * (`HapoalimDepositsTaxCollectionCoreSchema`). The required fields are what the server requires;
 * the other uploaded ones may be null, but their keys must be there (the server overwrites a stored
 * event with them, so a renamed key would null stored data). The scraper reports every other change
 * in the bank's response; this guards what reaches the server.
 */
const DepositTaxEventSchema = z.looseObject({
  eventSerialNumber: z.number().int(),
  executingDate: z.number().int(),
  actionTypeDescription: z.string(),
  taxEventAmount: z.number(),
  debitAmount: z.number(),
  crditAmount: z.number(),
  formattedExecutingDate: z.string().nullable(),
  shortProductName: z.string().nullable(),
  taxActionTypeDescription: z.string().nullable(),
  debitCurrencyShortedDescription: z.string().nullable(),
  additionalInformationExistenceSwitch: z.number().int().nullable(),
});

export const PoalimDepositsTaxEventsPayloadSchema = z.looseObject({
  savingsAndCurrentProductsTaxEvents: z.array(DepositTaxEventSchema).default([]),
});

export type PoalimDepositsTaxEventsPayload = z.infer<typeof PoalimDepositsTaxEventsPayloadSchema>;
