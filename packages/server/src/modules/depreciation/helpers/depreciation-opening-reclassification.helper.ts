import { roundToAgorot } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import {
  resolveAccumulatedDepreciationAccountId,
  type DepreciationCategoryAccountRow,
} from './depreciation-category-accounts.helper.js';

/** A ledger record that moves an amount from one account (debit) to another (credit) */
export type AccountTransfer = {
  id: string;
  chargeId: string | null;
  date: TimelessDateString;
  debitAccountId: string;
  creditAccountId: string;
  amount: number;
  description: string | null;
};

export type OpeningReclassificationGroup = {
  categoryId: string;
  /** accumulated depreciation of the category's assets at 1 January, from the asset records */
  openingAccumulatedDepreciation: number;
  /** the account the category was booked to in the year before */
  accountBeforeId: string;
  /** the account the category is booked to from this year */
  accountFromId: string;
};

export type OpeningReclassificationLine = {
  debitAccountId: string;
  creditAccountId: string;
  amount: number;
  /** what the asset records say has to move between the two accounts */
  openingAccumulatedDepreciation: number;
  /** what ledger records dated from 1 January on already moved between them, net */
  alreadyTransferred: number;
};

export type OpeningReclassificationBalance = {
  accountId: string;
  /** the account's credit balance in the ledger at 31 December of the year before */
  ledgerBalance: number;
  /** accumulated depreciation at that date of the assets booked to the account, by the records */
  assetBasedBalance: number;
  /** ledger minus asset records: what the asset records do not explain */
  difference: number;
};

export type OpeningReclassificationDraft = {
  year: number;
  date: TimelessDateString;
  groups: OpeningReclassificationGroup[];
  lines: OpeningReclassificationLine[];
  balances: OpeningReclassificationBalance[];
  postedTransfers: AccountTransfer[];
};

const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The draft of the entry that moves, at 1 January of `year`, the accumulated depreciation of
 * earlier years from the account each category was booked to before onto the account it is booked
 * to from `year`. Nothing is posted: it is for a bookkeeper to copy into a manual entry.
 *
 * - A category whose account does not change in `year`, or with nothing accumulated, needs no line.
 * - One line per pair of accounts: debit the old account, credit the new one, for the categories'
 *   opening accumulated depreciation less what ledger records dated from 1 January of `year` on
 *   already moved between the two (`transfers`, net of moves the other way). A line that comes out
 *   below zero is turned around: more was moved than the asset records give.
 * - `balances` compares, for every account a category was booked to before, the ledger at 31
 *   December of the year before with the asset records.
 */
export function buildOpeningReclassificationDraft(params: {
  year: number;
  fallbackAccountId: string;
  rows: readonly DepreciationCategoryAccountRow[];
  /** opening accumulated depreciation per category, from the asset records */
  openings: readonly { categoryId: string; amount: number }[];
  /** ledger records dated from 1 January of `year` on with both sides on accumulated accounts */
  transfers: readonly AccountTransfer[];
  /** credit balance of an account at 31 December of the year before */
  ledgerBalanceOf: (accountId: string) => number;
}): OpeningReclassificationDraft {
  const { year, fallbackAccountId, rows, openings, transfers, ledgerBalanceOf } = params;

  const openingByCategory = new Map<string, number>();
  for (const { categoryId, amount } of openings) {
    openingByCategory.set(categoryId, (openingByCategory.get(categoryId) ?? 0) + amount);
  }
  const groups: OpeningReclassificationGroup[] = [...openingByCategory.entries()]
    .sort(([a], [b]) => byId(a, b))
    .map(([categoryId, amount]) => ({
      categoryId,
      openingAccumulatedDepreciation: roundToAgorot(amount),
      accountBeforeId: resolveAccumulatedDepreciationAccountId(
        rows,
        categoryId,
        year - 1,
        fallbackAccountId,
      ),
      accountFromId: resolveAccumulatedDepreciationAccountId(
        rows,
        categoryId,
        year,
        fallbackAccountId,
      ),
    }));

  // what has to move per pair of accounts, old to new
  const pairKey = (fromId: string, toId: string) => `${fromId}>${toId}`;
  const toMove = new Map<string, { fromId: string; toId: string; amount: number }>();
  for (const group of groups) {
    if (group.accountBeforeId === group.accountFromId) {
      continue;
    }
    const key = pairKey(group.accountBeforeId, group.accountFromId);
    const pair = toMove.getOrInsertComputed(key, () => ({
      fromId: group.accountBeforeId,
      toId: group.accountFromId,
      amount: 0,
    }));
    pair.amount += group.openingAccumulatedDepreciation;
  }

  const accounts = new Set<string>();
  for (const pair of toMove.values()) {
    accounts.add(pair.fromId).add(pair.toId);
  }
  const postedTransfers = transfers.filter(
    transfer => accounts.has(transfer.debitAccountId) && accounts.has(transfer.creditAccountId),
  );

  const lines: OpeningReclassificationLine[] = [];
  for (const pair of [...toMove.values()].sort(
    (a, b) => byId(a.fromId, b.fromId) || byId(a.toId, b.toId),
  )) {
    let alreadyTransferred = 0;
    for (const transfer of postedTransfers) {
      if (transfer.debitAccountId === pair.fromId && transfer.creditAccountId === pair.toId) {
        alreadyTransferred += transfer.amount;
      } else if (
        transfer.debitAccountId === pair.toId &&
        transfer.creditAccountId === pair.fromId
      ) {
        alreadyTransferred -= transfer.amount;
      }
    }
    alreadyTransferred = roundToAgorot(alreadyTransferred);
    const opening = roundToAgorot(pair.amount);
    const remaining = roundToAgorot(opening - alreadyTransferred);
    if (remaining === 0 && opening === 0 && alreadyTransferred === 0) {
      continue;
    }
    lines.push({
      debitAccountId: remaining < 0 ? pair.toId : pair.fromId,
      creditAccountId: remaining < 0 ? pair.fromId : pair.toId,
      amount: Math.abs(remaining),
      openingAccumulatedDepreciation: opening,
      alreadyTransferred,
    });
  }

  const assetBased = new Map<string, number>();
  for (const group of groups) {
    assetBased.set(
      group.accountBeforeId,
      (assetBased.get(group.accountBeforeId) ?? 0) + group.openingAccumulatedDepreciation,
    );
  }
  const balances: OpeningReclassificationBalance[] = [...assetBased.entries()]
    .sort(([a], [b]) => byId(a, b))
    .map(([accountId, assetBasedBalance]) => {
      const ledgerBalance = roundToAgorot(ledgerBalanceOf(accountId));
      return {
        accountId,
        ledgerBalance,
        assetBasedBalance: roundToAgorot(assetBasedBalance),
        difference: roundToAgorot(ledgerBalance - assetBasedBalance),
      };
    });

  return {
    year,
    date: `${year}-01-01` as TimelessDateString,
    groups,
    lines,
    balances,
    postedTransfers,
  };
}
