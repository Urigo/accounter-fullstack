import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { Report1323Model } from './report-1323.helper.js';

/**
 * The final copy of a year's form: the form as it was computed, stored as JSON. A stored copy
 * outlives the code that wrote it, so it is read through a schema: a field a later version adds
 * gets a default here, and a copy this code cannot read is refused rather than shown half empty.
 */

const storedAmount = z.object({
  field: z.string(),
  amount: z.number().nullable(),
  typed: z.boolean(),
  carried: z.number().nullable(),
  countries: z.array(
    z.object({
      country: z.string().nullable(),
      cellId: z.string(),
      amount: z.number(),
      typed: z.boolean(),
    }),
  ),
});

const storedModel = z.object({
  version: z.literal(1),
  ownerId: z.string(),
  year: z.number().int(),
  company: z.object({ name: z.string(), taxFileNumber: z.string().nullable() }),
  taxRate: z.number().nullable(),
  form: z.object({
    amounts: z.array(storedAmount),
    otherIncomeDescription: z.string().nullable(),
    refundDeclared: z.boolean().nullable(),
  }),
  hasContent: z.boolean(),
  foreignTaxCredit: z
    .array(
      z.object({
        kind: z.enum(['DIVIDEND', 'INTEREST']),
        income: z.number(),
        incomeCounted: z.number(),
        taxOnForm: z.number(),
        taxCounted: z.number(),
        israeliTax: z.number(),
        otherTax: z.number(),
        taxInBooks: z.number(),
        carriedTax: z.number(),
        typedTax: z.number(),
        credited: z.number(),
        unused: z.number(),
      }),
    )
    .nullable(),
  changedCells: z.array(z.object({ cellId: z.string(), value: z.string() })),
  unusedCells: z.array(z.string()),
  checks: z.array(
    z.object({
      key: z.string(),
      status: z.enum(['PASS', 'FAIL', 'INFO']),
      message: z.string(),
      details: z.array(z.string()),
    }),
  ),
});

/** A stored copy as the form; null when it is not one this code can read */
export function parseStoredReport1323(raw: unknown): Report1323Model | null {
  const parsed = storedModel.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** What a reader of the printed form sees: not the checks, nor which cells were typed */
function printedContentOf({ company, year, taxRate, form }: Report1323Model) {
  return {
    company,
    year,
    taxRate,
    otherIncomeDescription: form.otherIncomeDescription,
    refundDeclared: form.refundDeclared,
    amounts: Object.fromEntries(
      form.amounts.map(({ field, amount, countries }) => [
        field,
        { amount, countries: countries.map(part => ({ of: part.country, amount: part.amount })) },
      ]),
    ),
  };
}

/** Whether the form as computed now prints differently from the copy that was finalized */
export function differsFromFinal(live: Report1323Model, final: Report1323Model): boolean {
  return !isDeepStrictEqual(printedContentOf(live), printedContentOf(final));
}
