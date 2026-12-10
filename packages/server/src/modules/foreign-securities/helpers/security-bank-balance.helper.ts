import { SecurityTradeType } from '../../../shared/enums.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { AccountTuple } from './match-security-executions.helper.js';
import { accountTupleKey } from './security-account.helper.js';
import { toSecurityTradeType } from './security-execution-enums.helper.js';
import { calculateSecurityPosition, type PositionExecution } from './security-position.helper.js';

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
  /** False once a newer scrape of the same day no longer lists it: units are then 0 */
  listed: boolean;
};

/** The bank's figures for a holding in one account, on the account's latest day for it. */
export type BankBalanceSnapshot = {
  ownerId: string;
  account: AccountTuple;
  asOfDate: TimelessDateString;
  /** Null for a holding the account's latest scrape no longer lists and that has no row that day */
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
    scrapedAt: Date | null = null,
  ): BankBalanceSnapshot => ({
    ownerId,
    account,
    asOfDate,
    scrapedAt,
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

    const scrapedAt = new Date(Math.max(...dayRows.map(row => row.scraped_at.getTime())));
    // Every row of the day was emptied by a later scrape of that day: the bank no longer lists it.
    if (!dayRows.some(row => row.listed)) {
      snapshots.push(unlisted(ownerId, account, asOfDate, scrapedAt));
      continue;
    }

    // Rows a later scrape of the day emptied add nothing to the units but keep their morning units:
    // the holding was there at the start of the day. Their per-unit figures and currency are those
    // of an earlier scrape, so those come from the rows still listed.
    const listedRows = dayRows.filter(row => row.listed);
    snapshots.push({
      ownerId,
      account,
      asOfDate,
      scrapedAt,
      listed: true,
      units: sumOrNull(dayRows, row => row.units) ?? 0,
      morningUnits: sumOrNull(dayRows, row => row.morning_units),
      lastRate: agreedOrNull(listedRows, row => row.last_rate),
      averagePrice: agreedOrNull(listedRows, row => row.average_price),
      value: sumOrNull(dayRows, row => row.value),
      valueIls: sumOrNull(dayRows, row => row.value_ils),
      averagePriceValue: sumOrNull(dayRows, row => row.average_price_value),
      currencyCode: commonCurrency(listedRows),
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
 * Compares the bank's units with the executions'.
 *
 * The bank's start-of-day units are compared with every execution before the day: a trade later
 * that day, or not ingested yet, cannot make them differ. A split booked as a transfer dated on
 * the day itself may already be in the bank's morning units, though, so the morning units also
 * match when they equal the executions before the day plus that day's transfers and stock
 * distributions. Without morning units, the current units are compared with every execution
 * through the day.
 *
 * A holding the bank no longer lists has no start-of-day units to compare: what the bank says is
 * that none is held now. Its zero is compared with every execution through the scrape day, so a
 * sale that day matches once its execution is ingested, and shows as a mismatch until then.
 *
 * `derivedQuantity` is the cut that matched, or the plain start of day (end of day without
 * morning units or for an unlisted holding) when none did.
 */
export function reconcileBankBalance(
  snapshot: BankBalanceSnapshot,
  accountExecutions: readonly PositionExecution[],
): ReconciledBankBalance {
  const { asOfDate } = snapshot;
  const startOfDay = () => derivedQuantityAsOf(accountExecutions, asOfDate, true);
  const withDayAdjustments = () => derivedQuantityAsOf(accountExecutions, asOfDate, true, true);
  const endOfDay = () => derivedQuantityAsOf(accountExecutions, asOfDate, false);

  let bankUnits: number;
  let cuts: Array<() => number>;
  if (!snapshot.listed) {
    bankUnits = 0;
    cuts = [endOfDay];
  } else if (snapshot.morningUnits == null) {
    bankUnits = snapshot.units;
    cuts = [endOfDay];
  } else {
    bankUnits = snapshot.morningUnits;
    cuts = [startOfDay, withDayAdjustments];
  }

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

/** Whether every account agrees; null when the bank reported nothing to compare with. */
export function allBankUnitsMatch(balances: readonly ReconciledBankBalance[]): boolean | null {
  if (balances.length === 0) {
    return null;
  }
  return balances.every(balance => balance.unitsMatch);
}
