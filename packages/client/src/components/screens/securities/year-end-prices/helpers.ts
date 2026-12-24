import type { Currency } from '../../../../gql/graphql.js';
import type { SecurityYearEndPriceInput } from '../../../../gql/schema-types.js';

/** The first year the screen offers */
export const MIN_YEAR_END_PRICES_YEAR = 2015;

/**
 * The year of the `?year=` parameter when it is one the screen offers, else the last year: the one
 * whose annual reports are usually being prepared
 */
export function resolveYearEndPricesYear(
  yearParam: string | null,
  today: Date = new Date(),
): number {
  const current = today.getFullYear();
  if (yearParam && /^\d{4}$/.test(yearParam)) {
    const year = Number.parseInt(yearParam, 10);
    if (year >= MIN_YEAR_END_PRICES_YEAR && year <= current) {
      return year;
    }
  }
  return Math.max(MIN_YEAR_END_PRICES_YEAR, current - 1);
}

/** The years the screen offers, newest first */
export function selectableYearEndPricesYears(today: Date = new Date()): number[] {
  const years: number[] = [];
  for (let year = today.getFullYear(); year >= MIN_YEAR_END_PRICES_YEAR; year -= 1) {
    years.push(year);
  }
  return years;
}

/**
 * A price as typed: a non-negative number, null for an empty field (no price), or `'invalid'`.
 * Thousands separators are allowed.
 */
export function parsePriceDraft(text: string): number | null | 'invalid' {
  const trimmed = text.trim().replaceAll(',', '');
  if (trimmed === '') {
    return null;
  }
  if (!/^\d*\.?\d+$|^\d+\.$/.test(trimmed)) {
    return 'invalid';
  }
  const value = Number(trimmed);
  return Number.isFinite(value) && value >= 0 ? value : 'invalid';
}

export type PriceRow = {
  securityId: string;
  /** The holding currency, which the price is entered in; null when not known */
  currency: Currency | null;
  /** The price saved for the date, if any */
  savedPrice: number | null;
};

/**
 * What saving the drafts would send: each row whose typed price differs from the saved one. An
 * emptied field removes the saved price. Rows with an invalid draft or no known currency are
 * skipped; `invalid` lists the invalid ones, so the screen can hold the save back.
 */
export function changedPrices(
  rows: readonly PriceRow[],
  drafts: Readonly<Record<string, string>>,
): { changes: SecurityYearEndPriceInput[]; invalid: string[] } {
  const changes: SecurityYearEndPriceInput[] = [];
  const invalid: string[] = [];
  for (const row of rows) {
    const draft = drafts[row.securityId];
    if (draft === undefined || !row.currency) {
      continue;
    }
    const price = parsePriceDraft(draft);
    if (price === 'invalid') {
      invalid.push(row.securityId);
      continue;
    }
    if (price === row.savedPrice) {
      continue;
    }
    changes.push({ securityId: row.securityId, price, currency: row.currency });
  }
  return { changes, invalid };
}

/** An amount with its currency, for the computed columns */
export function formatMoney(amount: number, currency: Currency): string {
  return `${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}

/**
 * How far apart the bank's price and the market-data provider's close of one holding may be, as a
 * share of the bank's, before the screen points it out: closes of one trading day agree to within
 * rounding, and those of two different days to within a day's move.
 */
export const PRICE_SOURCES_SAME_DAY_TOLERANCE = 0.01;
export const PRICE_SOURCES_OTHER_DAY_TOLERANCE = 0.02;
/** Beyond this, the two are not the same price: another listing, a split, pence read as pounds */
export const PRICE_SOURCES_ERROR_THRESHOLD = 0.05;

/**
 * What to make of the gap between the bank's price and the provider's close: nothing, worth a
 * look (`'check'`), or one of the two is wrong (`'mismatch'`)
 */
export function assessPriceSourcesDeviation(
  deviation: number | null | undefined,
  sameDay: boolean,
): 'ok' | 'check' | 'mismatch' {
  if (deviation == null) {
    return 'ok';
  }
  if (deviation > PRICE_SOURCES_ERROR_THRESHOLD) {
    return 'mismatch';
  }
  const tolerance = sameDay ? PRICE_SOURCES_SAME_DAY_TOLERANCE : PRICE_SOURCES_OTHER_DAY_TOLERANCE;
  return deviation > tolerance ? 'check' : 'ok';
}

/** A share as a percentage, e.g. 0.0234 as "2.3%" */
export function formatShare(share: number): string {
  return `${(share * 100).toLocaleString(undefined, { maximumFractionDigits: 1 })}%`;
}
