import type { TimelessDateString } from '../../../shared/types/index.js';
import type { AccountTuple } from './match-security-executions.helper.js';
import { accountTupleKey } from './security-account.helper.js';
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
  /** What the executions add up to: at the start of `asOfDate` when compared with morning units, otherwise at its end */
  derivedQuantity: number;
  unitsMatch: boolean;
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

/** A per-unit figure means something only for a single key: two keys' prices cannot be added. */
function singleOrNull(
  rows: readonly BankBalanceRow[],
  pick: (row: BankBalanceRow) => string | null,
) {
  return rows.length === 1 ? toNumber(pick(rows[0])) : null;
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
 * Poalim keys (several keys can name one security); those are added up. `accountLatestDates`
 * holds each account's latest scraped day across every holding, keyed by `ownedAccountKey`.
 * Every upload carries an account's full list, so a holding whose latest day is older than its
 * account's was no longer listed on the account's latest day: it is reported as held at zero
 * on that day.
 */
export function buildBankBalanceSnapshots(
  rows: readonly BankBalanceRow[],
  accountLatestDates: ReadonlyMap<string, TimelessDateString>,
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

  const snapshots: BankBalanceSnapshot[] = [];
  for (const [key, accountRows] of byAccount) {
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
      snapshots.push({
        ownerId,
        account,
        asOfDate: accountLatestDate,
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
      lastRate: singleOrNull(dayRows, row => row.last_rate),
      averagePrice: singleOrNull(dayRows, row => row.average_price),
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
 * The units the executions add up to as of a day: before it (`startOfDay`) or through it. The
 * executions must already be the one account's.
 */
export function derivedQuantityAsOf(
  executions: readonly PositionExecution[],
  date: TimelessDateString,
  startOfDay: boolean,
): number {
  return calculateSecurityPosition(
    executions.filter(execution =>
      startOfDay ? execution.trade_date < date : execution.trade_date <= date,
    ),
  ).quantity;
}

/**
 * Compares the bank's units with the executions'. The bank's start-of-day units are compared with
 * every execution before the day: a trade later that day, or not ingested yet, cannot make them
 * differ. Without them, the current units are compared with every execution through the day.
 */
export function reconcileBankBalance(
  snapshot: BankBalanceSnapshot,
  accountExecutions: readonly PositionExecution[],
): ReconciledBankBalance {
  const startOfDay = snapshot.morningUnits != null;
  const bankUnits = snapshot.morningUnits ?? snapshot.units;
  const derivedQuantity = derivedQuantityAsOf(accountExecutions, snapshot.asOfDate, startOfDay);
  return {
    ...snapshot,
    derivedQuantity,
    unitsMatch: Math.abs(bankUnits - derivedQuantity) <= BANK_UNITS_TOLERANCE,
  };
}

/** Whether every account agrees; null when the bank reported nothing to compare with. */
export function allBankUnitsMatch(balances: readonly ReconciledBankBalance[]): boolean | null {
  if (balances.length === 0) {
    return null;
  }
  return balances.every(balance => balance.unitsMatch);
}
