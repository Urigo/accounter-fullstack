import { z } from 'zod';

/**
 * A single deposits tax event from Poalim's deposits tax-collection report
 * (`deposits-and-savings/taxCollection?view=savingsAndCurrentProducts`).
 *
 * On every principal event of a deposit the bank realizes the interest accrued on
 * the whole deposit: the withdrawn share is paid out (`actionTypeDescription`
 * "משיכה"), the rest is capitalized into the deposit ("תשלום ריבית ל"), and tax is
 * charged (`debitAmount`) or credited (`crditAmount` — the bank's spelling) per row.
 *
 * Rows carry no account or deposit id; `eventSerialNumber` restarts every day.
 * `actionTypeDescription` is a free string so unseen action types still load.
 */
const PoalimDepositTaxEventStrictSchema = z.strictObject({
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
});

const PoalimMessageSchema = z.strictObject({
  messageCode: z.number(),
  messageDescription: z.string(),
  messageTypeCode: z.string(),
});

/** The tax-collection report: the strict schema (see `two-tier.ts`). */
export const HapoalimDepositsTaxCollectionStrictSchema = z.strictObject({
  savingsAndCurrentProductsTaxEvents: z.array(PoalimDepositTaxEventStrictSchema).default([]),
  messages: z.array(PoalimMessageSchema).optional(),
});

/**
 * The fields of a tax event that the upload uses, checked; everything else is passed through as
 * sent. The required ones are what the server requires. The other uploaded fields may be null, but
 * their keys must be there: the server overwrites a stored event with what is uploaded, so a key
 * the bank renamed would null stored data. A missing key makes the report unusable.
 */
const PoalimDepositTaxEventCoreSchema = z.looseObject({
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

/** The keys of the report other than its events that the bank sends, which may come on their own. */
const TAX_EVENTS_SIBLING_KEYS: ReadonlySet<string> = new Set(['messages']);

/**
 * The core schema of the tax-collection report (see `two-tier.ts`). A missing events list is an
 * empty one only when the report carries nothing else: next to other keys the list was most likely
 * renamed, and an empty list would pass for "no events".
 */
export const HapoalimDepositsTaxCollectionCoreSchema = z
  .looseObject({
    savingsAndCurrentProductsTaxEvents: z.array(PoalimDepositTaxEventCoreSchema).optional(),
  })
  .superRefine((report, ctx) => {
    if (report.savingsAndCurrentProductsTaxEvents !== undefined) return;
    const others = Object.keys(report).filter(
      key => key !== 'savingsAndCurrentProductsTaxEvents' && !TAX_EVENTS_SIBLING_KEYS.has(key),
    );
    if (others.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['savingsAndCurrentProductsTaxEvents'],
        message: `missing while the report has ${others.join(', ')}: the list may have been renamed, so the events cannot be read.`,
      });
    }
  })
  .transform(report => ({
    ...report,
    savingsAndCurrentProductsTaxEvents: report.savingsAndCurrentProductsTaxEvents ?? [],
  }));

/** The report as `getDepositsTaxCollection` returns it: core fields typed, the rest as sent. */
export type HapoalimDepositsTaxCollection = z.infer<typeof HapoalimDepositsTaxCollectionCoreSchema>;
export type PoalimDepositTaxEvent = z.infer<typeof PoalimDepositTaxEventCoreSchema>;
/** The report when it passed the strict schema (`isValid: true`). */
export type HapoalimDepositsTaxCollectionStrict = z.infer<
  typeof HapoalimDepositsTaxCollectionStrictSchema
>;
export type PoalimDepositTaxEventStrict = z.infer<typeof PoalimDepositTaxEventStrictSchema>;
