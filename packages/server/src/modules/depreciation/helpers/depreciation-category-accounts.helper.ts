import { roundToAgorot } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';

/** A stored row: the accumulated depreciation account of a category from a tax year on */
export type DepreciationCategoryAccountRow = {
  category_id: string;
  effective_from_year: number;
  /** null: back to the business's one accumulated depreciation account from that year */
  accumulated_depreciation_tax_category_id: string | null;
};

/**
 * The accumulated depreciation account a category's depreciation of `year` is booked to: the
 * account of the category's row with the latest first year that is not after `year`, else
 * `fallbackAccountId` (the one account of the admin context). A business with no rows gets the
 * fallback for every category and year, as before the mapping existed.
 */
export function resolveAccumulatedDepreciationAccountId(
  rows: readonly DepreciationCategoryAccountRow[],
  categoryId: string,
  year: number,
  fallbackAccountId: string,
): string {
  let inForce: DepreciationCategoryAccountRow | undefined;
  for (const row of rows) {
    if (row.category_id !== categoryId || row.effective_from_year > year) {
      continue;
    }
    if (!inForce || row.effective_from_year > inForce.effective_from_year) {
      inForce = row;
    }
  }
  return inForce?.accumulated_depreciation_tax_category_id ?? fallbackAccountId;
}

/** What one accumulated depreciation account is credited for a year */
export type AccumulatedDepreciationCredit = { accountId: string; amount: number };

/**
 * The year's credits to accumulated depreciation, one per account, from the depreciation of each
 * category.
 *
 * - One account (every business without a mapping, and every year before one starts): a single
 *   credit of `total`, the exact figure booked before the mapping existed.
 * - Several accounts: one amount per account, adding up to `total`. An amount below zero (a
 *   category whose year nets negative) is a debit to that account; the caller books it so. The
 *   depreciation engine gives whole shekels, so nothing is left over; the rounding to agorot and
 *   the remainder that goes to the largest amount only guard against float noise in the sums.
 *
 * Accounts are ordered by id, so generating twice gives the same records in the same order.
 */
export function splitAccumulatedDepreciationCredits(
  amounts: readonly { accountId: string; amount: number }[],
  total: number,
): AccumulatedDepreciationCredit[] {
  const byAccount = new Map<string, number>();
  for (const { accountId, amount } of amounts) {
    if (amount !== 0) {
      byAccount.set(accountId, (byAccount.get(accountId) ?? 0) + amount);
    }
  }
  const accounts = [...byAccount.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  if (accounts.length === 0) {
    return [];
  }
  if (accounts.length === 1) {
    return [{ accountId: accounts[0][0], amount: total }];
  }
  const credits = accounts.map(([accountId, amount]) => ({
    accountId,
    amount: roundToAgorot(amount),
  }));
  const remainder = roundToAgorot(
    roundToAgorot(total) - credits.reduce((sum, credit) => sum + credit.amount, 0),
  );
  if (remainder !== 0) {
    let largest = credits[0];
    for (const credit of credits) {
      if (Math.abs(credit.amount) > Math.abs(largest.amount)) {
        largest = credit;
      }
    }
    largest.amount = roundToAgorot(largest.amount + remainder);
  }
  return credits.filter(credit => credit.amount !== 0);
}

/**
 * Why a mapping row that starts in `effectiveFromYear` cannot be saved, changed or removed while
 * the ledger is locked up to `ledgerLock`: null when it can. A row changes what is booked from 1
 * January of its first year on, so that whole year has to be open. Otherwise regenerating a
 * locked year would no longer give what is stored, and the difference would be posted again in
 * the open period.
 */
export function lockedDepreciationCategoryAccountMessage(
  effectiveFromYear: number,
  ledgerLock: TimelessDateString | null | undefined,
): string | null {
  if (!ledgerLock || ledgerLock < `${effectiveFromYear}-01-01`) {
    return null;
  }
  const firstOpenYear = Number(ledgerLock.slice(0, 4)) + 1;
  return `The ledger is locked until ${ledgerLock}, so the accumulated depreciation account of a depreciation category cannot change from ${effectiveFromYear}. Start it from ${firstOpenYear} or later, or reopen the ledger first.`;
}
