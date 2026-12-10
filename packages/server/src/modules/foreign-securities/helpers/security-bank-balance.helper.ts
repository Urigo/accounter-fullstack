import { SecurityTradeType } from '../../../shared/enums.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { AccountTuple } from './match-security-executions.helper.js';
import { accountTupleKey } from './security-account.helper.js';
import { toSecurityTradeType } from './security-execution-enums.helper.js';
import {
  calculateSecurityPosition,
  QUANTITY_DIRECTION,
  type PositionExecution,
} from './security-position.helper.js';

/**
 * How far the bank's units and the units the executions add up to may differ and still count as
 * equal. Units are fractional for funds, so their sums carry floating-point residue; the bank
 * reports units to a few decimals. Two orders of magnitude above `QUANTITY_EPSILON`, well below
 * any real unit difference.
 */
export const BANK_UNITS_TOLERANCE = 1e-4;

/**
 * One stored row of the bank's figures for a holding, as the snapshot loader selects it: the
 * account's latest day for the security business, under one of the business's Poalim keys.
 */
export type BankBalanceRow = {
  owner_id: string;
  bank_number: number;
  branch_number: number;
  account_number: number;
  security_key: string;
  as_of_date: TimelessDateString;
  scraped_at: Date;
  units: string;
  morning_units: string | null;
  last_rate: string | null;
  average_price: string | null;
  value: string | null;
  value_ils: string | null;
  average_price_value: string | null;
  currency_code: string | null;
};

/** The bank's figures for a holding in one account, on the account's latest day for it. */
export type BankBalanceSnapshot = {
  ownerId: string;
  account: AccountTuple;
  asOfDate: TimelessDateString;
  /** Null for a holding the account's latest scrape no longer lists */
  scrapedAt: Date | null;
  /** False when the account's latest scrape no longer lists the holding: the bank holds none */
  listed: boolean;
  units: number;
  morningUnits: number | null;
  /** Per-unit, in the security's own price units; null when more than one key contributes */
  lastRate: number | null;
  averagePrice: number | null;
  /** In `currencyCode` */
  value: number | null;
  valueIls: number | null;
  averagePriceValue: number | null;
  /** As the bank spells it; null when absent or when the contributing keys disagree */
  currencyCode: string | null;
};

/** A snapshot with the units the executions add up to as of its day, and whether they agree. */
export type ReconciledBankBalance = BankBalanceSnapshot & {
  /**
   * What the executions add up to: at the start of `asOfDate` when compared with morning units
   * (with that day's transfers and stock distributions too, when that is the cut that matches),
   * otherwise at its end
   */
  derivedQuantity: number;
  unitsMatch: boolean;
};

/** An account a security was traded in, and the day of its first execution there */
export type TradedAccount = {
  ownerId: string;
  account: AccountTuple;
  firstTradeDate: TimelessDateString;
};

/** Keys an account by tenant too: account numbers only identify an account within one tenant. */
export const ownedAccountKey = (ownerId: string, account: AccountTuple): string =>
  `${ownerId}:${accountTupleKey(account)}`;

const toNumber = (value: string | null): number | null => {
  if (value == null) {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/** The sum of every row's value, or null when any row lacks one: a partial sum would mislead. */
function sumOrNull(rows: readonly BankBalanceRow[], pick: (row: BankBalanceRow) => string | null) {
  let total = 0;
  for (const row of rows) {
    const value = toNumber(pick(row));
    if (value == null) {
      return null;
    }
    total += value;
  }
  return total;
}

/**
 * A per-unit figure cannot be added up across rows (two keys, or two sub-accounts of one key), so
 * it is reported only when every row gives the same one.
 */
function agreedOrNull(
  rows: readonly BankBalanceRow[],
  pick: (row: BankBalanceRow) => string | null,
) {
  const values = rows.map(row => toNumber(pick(row)));
  const [first] = values;
  return first != null && values.every(value => value === first) ? first : null;
}

function commonCurrency(rows: readonly BankBalanceRow[]): string | null {
  const codes = new Set(rows.map(row => row.currency_code));
  if (codes.size !== 1) {
    return null;
  }
  return [...codes][0] ?? null;
}

/**
 * The bank's latest figures for one security business, one snapshot per account.
 *
 * `rows` are the business's rows on each account's latest day for it, possibly under several
 * Poalim keys (several keys can name one security) and sub-accounts; those are added up.
 * `accountLatestDates` holds each account's latest recorded scrape day, keyed by
 * `ownedAccountKey`, including scrapes that listed nothing.
 *
 * Every upload carries an account's full list, so a holding is reported as held at zero on its
 * account's latest scraped day when that scrape did not list it: when its latest row is older,
 * and when it has no row in an account it was traded in (`tradedAccounts`) that was scraped on or
 * after the account's first execution of it. An account never scraped since that first execution
 * is left out: the bank has said nothing about the holding there. Pass no `tradedAccounts` for a
 * security the bank's rows cannot be found for (one without a Poalim key): its missing rows say
 * nothing about what the bank holds.
 */
export function buildBankBalanceSnapshots(
  rows: readonly BankBalanceRow[],
  accountLatestDates: ReadonlyMap<string, TimelessDateString>,
  tradedAccounts: readonly TradedAccount[] = [],
): BankBalanceSnapshot[] {
  const byAccount = new Map<string, BankBalanceRow[]>();
  for (const row of rows) {
    const key = ownedAccountKey(row.owner_id, {
      bankNumber: row.bank_number,
      branchNumber: row.branch_number,
      accountNumber: row.account_number,
    });
    const accountRows = byAccount.get(key);
    if (accountRows) {
      accountRows.push(row);
    } else {
      byAccount.set(key, [row]);
    }
  }

  const unlisted = (
    ownerId: string,
    account: AccountTuple,
    asOfDate: TimelessDateString,
  ): BankBalanceSnapshot => ({
    ownerId,
    account,
    asOfDate,
    scrapedAt: null,
    listed: false,
    units: 0,
    morningUnits: null,
    lastRate: null,
    averagePrice: null,
    value: null,
    valueIls: null,
    averagePriceValue: null,
    currencyCode: null,
  });

  const snapshots: BankBalanceSnapshot[] = [];
  for (const { ownerId, account, firstTradeDate } of tradedAccounts) {
    const key = ownedAccountKey(ownerId, account);
    const accountLatestDate = accountLatestDates.get(key);
    if (byAccount.has(key) || !accountLatestDate || accountLatestDate < firstTradeDate) {
      continue;
    }
    // Several executions name the same account: one snapshot for it.
    byAccount.set(key, []);
    snapshots.push(unlisted(ownerId, account, accountLatestDate));
  }

  for (const [key, accountRows] of byAccount) {
    if (accountRows.length === 0) {
      continue;
    }
    // The latest day only, in case the caller passed more than that.
    const asOfDate = accountRows.reduce<TimelessDateString>(
      (latest, row) => (row.as_of_date > latest ? row.as_of_date : latest),
      accountRows[0].as_of_date,
    );
    const dayRows = accountRows.filter(row => row.as_of_date === asOfDate);
    const [first] = dayRows;
    const ownerId = first.owner_id;
    const account: AccountTuple = {
      bankNumber: first.bank_number,
      branchNumber: first.branch_number,
      accountNumber: first.account_number,
    };

    const accountLatestDate = accountLatestDates.get(key);
    if (accountLatestDate && accountLatestDate > asOfDate) {
      snapshots.push(unlisted(ownerId, account, accountLatestDate));
      continue;
    }

    snapshots.push({
      ownerId,
      account,
      asOfDate,
      scrapedAt: new Date(Math.max(...dayRows.map(row => row.scraped_at.getTime()))),
      listed: true,
      units: sumOrNull(dayRows, row => row.units) ?? 0,
      morningUnits: sumOrNull(dayRows, row => row.morning_units),
      lastRate: agreedOrNull(dayRows, row => row.last_rate),
      averagePrice: agreedOrNull(dayRows, row => row.average_price),
      value: sumOrNull(dayRows, row => row.value),
      valueIls: sumOrNull(dayRows, row => row.value_ils),
      averagePriceValue: sumOrNull(dayRows, row => row.average_price_value),
      currencyCode: commonCurrency(dayRows),
    });
  }

  return snapshots.sort((a, b) =>
    accountTupleKey(a.account).localeCompare(accountTupleKey(b.account)),
  );
}

/**
 * Executions that move units without a trade: a split or a consolidation is booked as one of
 * these, and the bank may already count it in the morning units of the day it is dated.
 */
const UNIT_ADJUSTMENT_TYPES = new Set<SecurityTradeType>([
  SecurityTradeType.TransferIn,
  SecurityTradeType.TransferOut,
  SecurityTradeType.TransferInTwoSided,
  SecurityTradeType.TransferOutTwoSided,
  SecurityTradeType.StockDistribution,
]);

/**
 * The units the executions add up to as of a day: before it (`startOfDay`) or through it. The
 * executions must already be the one account's. `withDayAdjustments` adds, to the start of the
 * day, that day's transfers and stock distributions.
 */
export function derivedQuantityAsOf(
  executions: readonly PositionExecution[],
  date: TimelessDateString,
  startOfDay: boolean,
  withDayAdjustments = false,
): number {
  return calculateSecurityPosition(
    executions.filter(execution => {
      if (execution.trade_date < date) {
        return true;
      }
      if (execution.trade_date > date) {
        return false;
      }
      return (
        !startOfDay ||
        (withDayAdjustments && UNIT_ADJUSTMENT_TYPES.has(toSecurityTradeType(execution.trade_type)))
      );
    }),
  ).quantity;
}

const unitsAgree = (bankUnits: number, derived: number) =>
  Math.abs(bankUnits - derived) <= BANK_UNITS_TOLERANCE;

/**
 * Which way a day's executions move the holding: only adding units (buys, transfers in, stock
 * distributions), only removing them (sells, redemptions, transfers out), both, or neither.
 * Cash-only executions (dividends, interest) move no units and are left out.
 */
function dayDirection(
  executions: readonly PositionExecution[],
  date: TimelessDateString,
): 'none' | 'adds' | 'reduces' | 'mixed' {
  let adds = false;
  let reduces = false;
  for (const execution of executions) {
    if (execution.trade_date !== date) {
      continue;
    }
    const direction = QUANTITY_DIRECTION[toSecurityTradeType(execution.trade_type)];
    adds ||= direction > 0;
    reduces ||= direction < 0;
  }
  if (adds && reduces) {
    return 'mixed';
  }
  if (adds) {
    return 'adds';
  }
  return reduces ? 'reduces' : 'none';
}

/**
 * Compares the bank's units with the executions'.
 *
 * The bank's start-of-day units are compared with every execution before the day: a trade later
 * that day, or not ingested yet, cannot make them differ. A split booked as a transfer dated on
 * the day itself may already be in the bank's morning units, though, so the morning units also
 * match when they equal the executions before the day plus that day's transfers and stock
 * distributions. Without morning units, the current units are compared with every execution
 * through the day.
 *
 * A holding the day's scrape no longer lists has no morning units of its own, and an execution
 * has no time of day, so the scrape may have come before or after that day's executions. Its zero
 * is compared with the start of the day when all of the day's executions add units (the scrape
 * came before a buy), with the end of the day when all of them remove units (it came after a
 * sale), and with both on a day that does both, where it has to equal each. A mismatch this hides
 * on the latest scrape day resurfaces on the next scrape, once the day's executions are behind it.
 *
 * `derivedQuantity` is the cut that matched, or, when none did, the first cut that did not: the
 * plain start of day, or the end of day without morning units or for an unlisted holding on a day
 * that only removes units.
 */
export function reconcileBankBalance(
  snapshot: BankBalanceSnapshot,
  accountExecutions: readonly PositionExecution[],
): ReconciledBankBalance {
  const { asOfDate } = snapshot;
  const startOfDay = () => derivedQuantityAsOf(accountExecutions, asOfDate, true);
  const withDayAdjustments = () => derivedQuantityAsOf(accountExecutions, asOfDate, true, true);
  const endOfDay = () => derivedQuantityAsOf(accountExecutions, asOfDate, false);

  if (!snapshot.listed) {
    return reconcileUnlisted(
      snapshot,
      dayDirection(accountExecutions, asOfDate),
      startOfDay,
      endOfDay,
    );
  }

  const bankUnits = snapshot.morningUnits ?? snapshot.units;
  const cuts = snapshot.morningUnits == null ? [endOfDay] : [startOfDay, withDayAdjustments];
  let fallback: number | null = null;
  for (const cut of cuts) {
    const derivedQuantity = cut();
    fallback ??= derivedQuantity;
    if (unitsAgree(bankUnits, derivedQuantity)) {
      return { ...snapshot, derivedQuantity, unitsMatch: true };
    }
  }
  return { ...snapshot, derivedQuantity: fallback ?? 0, unitsMatch: false };
}

/** An unlisted holding's zero, against the cut its scrape day's executions allow. */
function reconcileUnlisted(
  snapshot: BankBalanceSnapshot,
  direction: ReturnType<typeof dayDirection>,
  startOfDay: () => number,
  endOfDay: () => number,
): ReconciledBankBalance {
  if (direction === 'reduces') {
    const derivedQuantity = endOfDay();
    return { ...snapshot, derivedQuantity, unitsMatch: unitsAgree(0, derivedQuantity) };
  }
  const start = startOfDay();
  if (direction !== 'mixed' || !unitsAgree(0, start)) {
    return { ...snapshot, derivedQuantity: start, unitsMatch: unitsAgree(0, start) };
  }
  const end = endOfDay();
  return { ...snapshot, derivedQuantity: end, unitsMatch: unitsAgree(0, end) };
}

/** Whether every account agrees; null when the bank reported nothing to compare with. */
export function allBankUnitsMatch(balances: readonly ReconciledBankBalance[]): boolean | null {
  if (balances.length === 0) {
    return null;
  }
  return balances.every(balance => balance.unitsMatch);
}
