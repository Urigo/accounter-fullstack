import { t } from '../../../i18n/index.js';
import type { ExtendedBusiness } from './trial-balance-report-account.js';
import type { ExtendedSortCode } from './trial-balance-report-sort-code.js';

export type SortCodeGroup = {
  sortCodes: Record<number, ExtendedSortCode>;
  /** sum of the opening balances (credit positive); 0 when the report has no opening balances */
  opening: number;
  /** sum of the debit movement of the period */
  totalDebit: number;
  /** sum of the credit movement of the period */
  totalCredit: number;
  /** sum of the credit (positive) balances */
  credit: number;
  /** sum of the debit (negative) balances */
  debit: number;
  /** sum of the balances: the closing balances when the report has opening balances */
  sum: number;
};

const EPSILON = 0.001;

const MISC_SORT_CODE = { id: '-999', key: -999, name: t('Misc') };

function isZero(amount: number | null | undefined): boolean {
  return !amount || (amount < EPSILON && amount > -EPSILON);
}

/**
 * Whether a from date opens a year. Only then does the report ask for opening balances: they zero
 * the profit and loss accounts and put their earlier result on the prior-years line, which is
 * right at the start of a year and wrong for a period that starts inside one.
 */
export function isYearStart(fromDate: string | null | undefined): boolean {
  return !!fromDate && fromDate.endsWith('-01-01');
}

/**
 * The accounts with no sort code that open with a balance. The server tells profit and loss from
 * balance sheet by sort code, so it carries such an account forward as a balance-sheet account; if
 * it is a profit and loss account, its history should be in the prior-years result instead.
 */
export function unclassifiedAccountsWithOpening(
  records: readonly ExtendedBusiness[],
): ExtendedBusiness[] {
  return records.filter(record => !record.business.sortCode && !isZero(record.openingBalance?.raw));
}

/** The balance an account ends the period with: its closing balance when there is one. */
export function accountBalance(record: ExtendedBusiness): number {
  return record.closingBalance?.raw ?? record.total.raw;
}

/** A foreign balance smaller than this is float noise; an amount of a crypto currency can be small. */
const FOREIGN_EPSILON = 1e-6;

/** Whether an amount in a foreign currency is one, and not zero */
export function isForeignAmount(amount: number | null | undefined): amount is number {
  return amount != null && Math.abs(amount) >= FOREIGN_EPSILON;
}

/**
 * The foreign currencies an account opens or closes the period with a balance in, by currency code.
 * None when the report has no opening balances: there is then only the period's movement.
 */
export function foreignBalances(
  record: ExtendedBusiness,
): ExtendedBusiness['foreignCurrenciesSum'] {
  return record.foreignCurrenciesSum
    .filter(
      ({ openingBalance, closingBalance }) =>
        isForeignAmount(openingBalance?.raw) || isForeignAmount(closingBalance?.raw),
    )
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

/**
 * The foreign currencies an account has a line for on screen: those it has a balance in, and those
 * an account that the income transfer closed moved in. That one has no closing balance in them.
 */
export function foreignLines(record: ExtendedBusiness): ExtendedBusiness['foreignCurrenciesSum'] {
  const balances = new Set(foreignBalances(record));
  return record.foreignCurrenciesSum
    .filter(
      sum =>
        balances.has(sum) ||
        (sum.openingBalance &&
          !sum.closingBalance &&
          (isForeignAmount(sum.debit.raw) || isForeignAmount(sum.credit.raw))),
    )
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

export interface GroupOptions {
  /** keep the accounts whose balance is zero and that had no movement in the period */
  includeZeroedAccounts: boolean;
  /**
   * keep the accounts whose balance is zero but that opened with a balance or had movement in the
   * period. Hidden on screen unless zeroed accounts are shown; the CSV always keeps them.
   */
  includeZeroBalanceWithMovement: boolean;
}

/** Groups the accounts of a trial balance by sort code, and the sort codes by hundreds. */
export function groupTrialBalance(
  records: readonly ExtendedBusiness[],
  { includeZeroedAccounts, includeZeroBalanceWithMovement }: GroupOptions,
): Record<number, SortCodeGroup> {
  const groups: Record<number, SortCodeGroup> = {};

  for (const original of records) {
    // use default group if no sort code
    const record: ExtendedBusiness = {
      ...original,
      business: {
        ...original.business,
        sortCode: original.business.sortCode ?? MISC_SORT_CODE,
      },
    };
    const sortCodeInfo = record.business.sortCode!;

    const opening = record.openingBalance?.raw ?? 0;
    const balance = accountBalance(record);
    const hadActivity = !isZero(opening) || !isZero(record.debit.raw) || !isZero(record.credit.raw);
    const keep =
      !isZero(balance) ||
      // zero in the local currency, but not in a foreign one
      record.foreignCurrenciesSum.some(sum => isForeignAmount(sum.closingBalance?.raw)) ||
      includeZeroedAccounts ||
      (hadActivity && includeZeroBalanceWithMovement);
    if (!keep) {
      continue;
    }

    const groupCode = Math.floor(sortCodeInfo.key / 100) * 100;
    groups[groupCode] ??= {
      sortCodes: {},
      opening: 0,
      totalCredit: 0,
      totalDebit: 0,
      credit: 0,
      debit: 0,
      sum: 0,
    };
    const group = groups[groupCode];

    group.sortCodes[sortCodeInfo.key] ??= {
      ...sortCodeInfo,
      opening: 0,
      totalCredit: 0,
      totalDebit: 0,
      records: [],
      credit: 0,
      debit: 0,
      sum: 0,
    };
    const sortCode = group.sortCodes[sortCodeInfo.key];

    sortCode.opening += opening;
    sortCode.totalCredit += record.credit.raw;
    sortCode.totalDebit += record.debit.raw;
    sortCode.sum += balance;
    group.opening += opening;
    group.totalCredit += record.credit.raw;
    group.totalDebit += record.debit.raw;
    group.sum += balance;

    if (balance > 0) {
      sortCode.credit += balance;
      group.credit += balance;
    } else {
      sortCode.debit += balance;
      group.debit += balance;
    }

    sortCode.records.push(record);
  }

  return groups;
}

export interface TrialBalanceTotals {
  opening: number;
  totalDebit: number;
  totalCredit: number;
  sum: number;
}

/**
 * The amounts the server computed that are on no account's row: the business has no retained
 * earnings account set (or the report leaves it out), so each is a line of its own.
 */
export interface RetainedEarningsLines {
  /** the result of the earlier years: it opens and closes the same */
  priorYearsResult?: number | null;
  /** the period's result that the income transfer moved to retained earnings; profit positive */
  periodResult?: number | null;
}

/**
 * The lines to show under the accounts: none of them when the retained earnings account carries
 * the amounts on its own row.
 */
export function retainedEarningsLines(sums: {
  retainedEarningsAccount?: unknown;
  priorYearsResult?: { raw: number } | null;
  periodResult?: { raw: number } | null;
}): RetainedEarningsLines {
  if (sums.retainedEarningsAccount) {
    return {};
  }
  return { priorYearsResult: sums.priorYearsResult?.raw, periodResult: sums.periodResult?.raw };
}

/** The report total: the groups plus the lines that are on no account's row. */
export function trialBalanceTotals(
  groups: Record<number, SortCodeGroup>,
  { priorYearsResult, periodResult }: RetainedEarningsLines = {},
): TrialBalanceTotals {
  const totals = Object.values(groups).reduce<TrialBalanceTotals>(
    (totals, group) => ({
      opening: totals.opening + group.opening,
      totalDebit: totals.totalDebit + group.totalDebit,
      totalCredit: totals.totalCredit + group.totalCredit,
      sum: totals.sum + group.sum,
    }),
    { opening: 0, totalDebit: 0, totalCredit: 0, sum: 0 },
  );
  totals.opening += priorYearsResult ?? 0;
  totals.sum += priorYearsResult ?? 0;
  // a profit is credited to retained earnings, a loss debited
  const result = periodResult ?? 0;
  totals.totalCredit += Math.max(result, 0);
  totals.totalDebit += Math.max(-result, 0);
  totals.sum += result;
  return totals;
}
