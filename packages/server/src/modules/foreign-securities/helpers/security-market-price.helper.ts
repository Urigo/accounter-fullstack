import type { Currency } from '../../../shared/enums.js';
import { formatCurrency } from '../../../shared/helpers/amount.js';
import { compareTimelessDates } from '../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { executionAccountKey, type AccountedExecution } from './security-account.helper.js';
import { calculateSecurityPosition, type PositionExecution } from './security-position.helper.js';

export type SecurityMarketPriceSource = 'HISTORY' | 'LAST_KNOWN';

/** A stored market price, read back from `poalim_security_prices` */
export type StoredMarketPrice = {
  id: string;
  ownerId: string;
  securityKey: string;
  date: TimelessDateString;
  source: SecurityMarketPriceSource;
  /** As the bank sent it: the divider is not applied */
  closePrice: number;
  /** 1 or 100; a stored null reads as 1 */
  currencyDivider: number;
  /** The bank's raw code */
  currencyCode: string | null;
  /** When the stored value was last written */
  fetchedAt: Date;
  /** The key's newest restatement when the row was written; null when the key had none */
  basisRestatementId: string | null;
};

/** A stored price with the split adjustment that applies to it */
export type MarketPrice = StoredMarketPrice & {
  /** What to multiply the stored price by to get the real price on its date; 1 when nothing applies */
  splitFactor: number;
  /** False while a split booked after the price's date is not known to be in the stored price */
  splitAdjustmentConfirmed: boolean;
};

/** A stored divider as a number: null, and anything that is not a positive number, reads as 1 */
export function toCurrencyDivider(raw: string | number | null | undefined): number {
  const divider = Number(raw);
  return raw == null || !Number.isFinite(divider) || divider <= 0 ? 1 : divider;
}

/**
 * The real price of one unit, in the main unit of its currency: the stored close times the split
 * factor, over the currency divider (a price in agorot, cents or pence, or a bond's percent of face
 * value, has a divider of 100).
 */
export function marketUnitPrice(
  price: Pick<MarketPrice, 'closePrice' | 'currencyDivider' | 'splitFactor'>,
): number {
  return (price.closePrice * price.splitFactor) / price.currencyDivider;
}

/**
 * The bank's currency code as a `Currency`, or null when there is none or it is not one we know.
 * `formatCurrency` reads a missing code as the local currency, hence the guard.
 */
export function marketPriceCurrency(code: string | null | undefined): Currency | null {
  const trimmed = code?.trim();
  return trimmed ? formatCurrency(trimmed.toUpperCase(), true) : null;
}

const SOURCE_RANK: Record<SecurityMarketPriceSource, number> = { HISTORY: 0, LAST_KNOWN: 1 };

/**
 * Of the latest prices of a security's several Poalim keys, the one to use: the newest, then a
 * history close over a last known price, then the lowest key. Null when there is none.
 *
 * Several keys for one security is rare: a key the bank replaced, or a dual listing (a Tel Aviv
 * key and a foreign one). For a dual listing this takes one listing's price for the whole holding.
 */
export function pickMarketPrice<
  T extends Pick<StoredMarketPrice, 'date' | 'source' | 'securityKey'>,
>(prices: readonly (T | null | undefined)[]): T | null {
  let picked: T | null = null;
  for (const price of prices) {
    if (!price) {
      continue;
    }
    if (
      !picked ||
      (compareTimelessDates(price.date, picked.date) ||
        SOURCE_RANK[picked.source] - SOURCE_RANK[price.source] ||
        picked.securityKey.localeCompare(price.securityKey, undefined, { numeric: true })) > 0
    ) {
      picked = price;
    }
  }
  return picked;
}

/** Several keys' price histories as one list: by date, then by key */
export function mergeMarketPriceHistories<
  T extends Pick<StoredMarketPrice, 'date' | 'securityKey'>,
>(histories: readonly (readonly T[])[]): T[] {
  return histories
    .flat()
    .sort(
      (a, b) =>
        compareTimelessDates(a.date, b.date) ||
        a.securityKey.localeCompare(b.securityKey, undefined, { numeric: true }),
    );
}

/**
 * Units held at the end of `date`: the position of the executions traded on or before it, added up
 * exactly as `SecurityPosition.quantity` adds up all of them.
 */
export function quantityOnDate(
  executions: readonly PositionExecution[],
  date: TimelessDateString,
): number {
  return calculateSecurityPosition(
    executions.filter(execution => compareTimelessDates(execution.trade_date, date) <= 0),
  ).quantity;
}

/**
 * Units held at the end of `date` in each account the executions were traded in, by account key
 * (`executionAccountKey`). They add up to `quantityOnDate` of all of them.
 */
export function quantitiesByAccountOnDate(
  executions: readonly (PositionExecution & AccountedExecution)[],
  date: TimelessDateString,
): Map<string, number> {
  const byAccount = new Map<string, (PositionExecution & AccountedExecution)[]>();
  for (const execution of executions) {
    const accountKey = executionAccountKey(execution);
    const group = byAccount.get(accountKey);
    if (group) {
      group.push(execution);
    } else {
      byAccount.set(accountKey, [execution]);
    }
  }
  return new Map(
    [...byAccount].map(([accountKey, accountExecutions]) => [
      accountKey,
      quantityOnDate(accountExecutions, date),
    ]),
  );
}

/**
 * One account's part of a position's value: its units, the split factor the stored price takes
 * for that account (see `adjustPriceForHolding`), and whether that factor is settled
 */
export type MarketValueShare = {
  quantity: number;
  splitFactor: number;
  confirmed: boolean;
};

/**
 * What the shares' units are worth at the stored `price`, each at its own split factor, in the
 * price's currency. Null without a price, or when its currency is not one we know.
 */
export function marketValueOf(
  shares: readonly Pick<MarketValueShare, 'quantity' | 'splitFactor'>[],
  price: Pick<MarketPrice, 'closePrice' | 'currencyDivider' | 'currencyCode'> | null,
): { amount: number; currency: Currency } | null {
  const currency = price ? marketPriceCurrency(price.currencyCode) : null;
  if (!price || !currency) {
    return null;
  }
  const amount = shares.reduce(
    (sum, share) =>
      sum + share.quantity * marketUnitPrice({ ...price, splitFactor: share.splitFactor }),
    0,
  );
  return { amount, currency };
}
