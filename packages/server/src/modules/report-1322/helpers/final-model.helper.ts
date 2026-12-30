import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { TimelessDateString } from '../../../shared/types/index.js';
import {
  FORM_1322_KEYS,
  FORM_CELLS,
  ROW_CELLS,
  SALE_CELL_NAMES,
  type FormCell,
  type RowCell,
} from './report-1322-cells.helper.js';
import type { Report1322Model } from './report-1322.helper.js';

/**
 * The final copy of a year's forms: the forms as they were computed, stored as JSON. A stored copy
 * outlives the code that wrote it, so it is read through a schema: a field a later version adds
 * gets a default here, and a copy this code cannot read is refused rather than shown half empty.
 */

const date = z.custom<TimelessDateString>(
  value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value),
);
const amount = z.number().nullable();

const storedRow = z.object({
  id: z.string(),
  saleId: z.string(),
  security: z.string(),
  boughtBeforeListing: z.boolean(),
  quantity: z.number(),
  purchaseDate: date.nullable(),
  originalPrice: amount,
  indexRatio: amount,
  adjustedPrice: amount,
  saleDate: date,
  consideration: amount,
  realGain: amount,
  loss: amount,
  purchaseCommission: z.number(),
  saleCommission: z.number(),
  overridden: z.array(z.enum(Object.keys(ROW_CELLS) as [RowCell, ...RowCell[]])),
  saleOverridden: z.array(z.enum(SALE_CELL_NAMES)),
});

const storedForm = z.object({
  key: z.enum(FORM_1322_KEYS),
  foreignAsset: z.boolean(),
  period: z.enum(['WITHHELD', 'H1', 'H2']),
  transactionSymbol: z.union([z.literal(60), z.literal(64), z.literal(65)]),
  soldToRelatedParty: z.boolean(),
  boughtFromRelatedParty: z.boolean(),
  reit: z.boolean(),
  withholdingAccounts: z.array(
    z.object({ bank: z.number(), branch: z.number(), account: z.number() }),
  ),
  forms867Count: z.number().nullable(),
  rows: z.array(storedRow),
  totalRealGain: z.number(),
  totalLoss: z.number(),
  gain: z.number(),
  currentLossOffset: z.number(),
  carriedLossOffset: z.number(),
  otherCapitalLossOffset: z.number(),
  businessLossOffset: z.number(),
  taxableIncome: z.number(),
  salesTotal: z.number(),
  lossesCarriedForward: z.number(),
  overridden: z.array(z.enum(Object.keys(FORM_CELLS) as [FormCell, ...FormCell[]])),
});

const storedModel = z.object({
  version: z.literal(1),
  ownerId: z.string(),
  year: z.number().int(),
  company: z.object({ name: z.string(), taxFileNumber: z.string().nullable() }),
  settings: z.object({
    withholdingRule: z.enum(['BY_SALE', 'ALL_WITHHELD', 'NONE_WITHHELD']),
    foreignAssetRule: z.enum(['BY_ISSUER', 'NONE_FOREIGN']),
  }),
  taxRate: z.number().nullable(),
  forms: z.array(storedForm),
  salesTotal: z.number(),
  annualTurnover: z.number(),
  nonTraded: z.object({ saleCount: z.number(), turnover: z.number(), result: z.number() }),
  lossesCarriedForward: z.number(),
  changedCells: z.array(z.object({ cellId: z.string(), value: z.string() })),
  checks: z.array(
    z.object({
      key: z.string(),
      status: z.enum(['PASS', 'FAIL', 'INFO']),
      message: z.string(),
      details: z.array(z.string()),
    }),
  ),
});

/** A stored copy as the forms; null when it is not one this code can read */
export function parseStoredReport1322(raw: unknown): Report1322Model | null {
  const parsed = storedModel.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * What a reader of the printed forms sees. The checks, which cells were typed and how much of a
 * price is commission are not printed.
 */
function printedContentOf({ company, year, taxRate, forms }: Report1322Model) {
  return {
    company,
    year,
    taxRate,
    forms: forms.map(({ overridden: _typed, rows, ...form }) => ({
      ...form,
      rows: rows.map(
        ({
          overridden: _typedCells,
          saleOverridden: _typedOnSale,
          purchaseCommission: _p,
          saleCommission: _s,
          ...row
        }) => row,
      ),
    })),
  };
}

/** Whether the forms as computed now print differently from the copy that was finalized */
export function differsFromFinal(live: Report1322Model, final: Report1322Model): boolean {
  return !isDeepStrictEqual(printedContentOf(live), printedContentOf(final));
}
