import { balanceSide } from '../../reports/helpers/dynamic-report-sign-split.helper.js';
import type { StatementItemRow, StatementRow } from './settings.helper.js';
import type { ClaimingRow, StatementClaims } from './statements-claims.helper.js';

/**
 * The exact amount of every row of a statement for one date or year
 * (`docs/financial-statements/spec.md`, "How an amount is computed", steps 3 to 6). Amounts are
 * agorot as the ledger adds up to them, fractions of an agora included: nothing is rounded here.
 */

export type AccountAmount = {
  accountId: string;
  /** agorot, positive on the side of the row it is counted in */
  amount: number;
};

export type StatementAmounts = {
  /** agorot of every item, note row, subtotal and total, positive on the row's own side */
  amounts: Map<string, number>;
  /**
   * The accounts counted in each item and note row, once the balances of the other sign have
   * moved. An item's list holds its own accounts only, not those of its note rows.
   */
  accounts: Map<string, AccountAmount[]>;
  /**
   * The row each account belongs to at this date or in this year. The statement's own claims,
   * unless the template has branches that send balances of one side elsewhere: then the claims
   * of the template as it is split by this date's figures.
   */
  claims: StatementClaims;
  /**
   * The accounts the template's own rule shows under another branch at this date, each with the
   * name of that branch.
   */
  movedByTemplate: ReadonlyMap<string, string>;
};

/** A sum of the ledger (credit less debit) as an amount that is positive on `side`. */
const oriented = (sum: number, side: StatementItemRow['side']): number =>
  side === 'credit' || sum === 0 ? sum : -sum;

const sumOf = (list: readonly AccountAmount[]): number =>
  list.reduce((total, { amount }) => total + amount, 0);

/**
 * Whether a sum of the ledger (credit less debit, in agorot) is on the other side of a row. Which
 * side a balance is on, or none, is the dynamic report's rule (`balanceSide`, which takes shekels
 * with a debit as positive): a balance of under half an agora has no side.
 */
const onOtherSide = (sum: number, side: StatementItemRow['side']): boolean => {
  const balance = balanceSide(sum === 0 ? 0 : -sum / 100);
  return balance !== null && balance !== side;
};

/**
 * @param sumOfAccount the account's sum in agorot, credit less debit: its balance at the date for
 *   a balance sheet, its movement in the year for a profit and loss
 */
export function computeStatementAmounts(
  rows: readonly StatementRow[],
  claimingRows: readonly ClaimingRow[],
  claims: StatementClaims,
  sumOfAccount: (accountId: string) => number,
  /** accounts the template's own rule already moved: a row's `splitBySignTo` leaves them */
  movedByTemplate: ReadonlyMap<string, string> = new Map(),
): StatementAmounts {
  const claimingByKey = new Map(claimingRows.map(row => [row.key, row]));
  const accounts = new Map<string, AccountAmount[]>(claimingRows.map(row => [row.key, []]));

  /** Whether an account of a row leaves it for the row its `splitBySignTo` names. */
  const movesOut = (row: ClaimingRow, accountId: string, deciding: number): boolean =>
    row.splitBySignTo !== undefined &&
    claimingByKey.has(row.splitBySignTo) &&
    // An account moves once: one that the template's own rule placed in this row stays.
    !movedByTemplate.has(accountId) &&
    onOtherSide(deciding, row.side);

  // What each row holds itself (credit less debit): the accounts that decide a net, which leaves
  // out those the template placed here by its own rule, and all of them.
  const netOf = new Map<string, number>();
  const heldBy = new Map<string, { accountId: string; sum: number }[]>();
  for (const [accountId, rowKey] of claims.rowOf) {
    const sum = sumOfAccount(accountId);
    if (!claimingByKey.has(rowKey) || sum === 0) {
      continue;
    }
    heldBy.set(rowKey, [...(heldBy.get(rowKey) ?? []), { accountId, sum }]);
    if (!movedByTemplate.has(accountId)) {
      netOf.set(rowKey, (netOf.get(rowKey) ?? 0) + sum);
    }
  }
  // An item's line is its own accounts and its note rows, so an item that splits by its net
  // decides on both: what its note rows keep once they have decided for themselves is added to
  // the net of its own accounts. Own accounts of 10 on the other side beside a note row of 100
  // stay, because the line is 90 on its own side.
  const noteRowsOf = new Map(
    rows.flatMap(row =>
      row.kind === 'item' ? [[row.key, (row.noteRows ?? []).map(noteRow => noteRow.key)]] : [],
    ),
  );
  /** What a row decides on with `splitBy: 'net'`. */
  const decidingNet = (row: ClaimingRow): number => {
    let net = netOf.get(row.key) ?? 0;
    for (const noteRowKey of noteRowsOf.get(row.key) ?? []) {
      const noteRow = claimingByKey.get(noteRowKey);
      if (!noteRow) {
        continue;
      }
      const noteRowNet = netOf.get(noteRowKey) ?? 0;
      for (const { accountId, sum } of heldBy.get(noteRowKey) ?? []) {
        if (!movesOut(noteRow, accountId, noteRow.splitBy === 'net' ? noteRowNet : sum)) {
          net += sum;
        }
      }
    }
    return net;
  };
  const decided = new Map<string, number>();
  for (const row of claimingRows) {
    if (row.splitBySignTo !== undefined && row.splitBy === 'net') {
      decided.set(row.key, decidingNet(row));
    }
  }

  for (const [rowKey, held] of heldBy) {
    const row = claimingByKey.get(rowKey)!;
    for (const { accountId, sum } of held) {
      // What is on the other side of its row moves to the row named for that, once: the target's
      // own `splitBySignTo` is not followed. By default each account moves on its own balance;
      // with `splitBy: 'net'` the whole row moves when its line is on the other side. An amount
      // under half an agora has no side, and stays.
      const moves = movesOut(row, accountId, row.splitBy === 'net' ? decided.get(rowKey)! : sum);
      const target = moves ? claimingByKey.get(row.splitBySignTo!)! : row;
      accounts.get(target.key)!.push({ accountId, amount: oriented(sum, target.side) });
    }
  }

  const amounts = new Map<string, number>();
  for (const row of claimingRows) {
    if (row.kind === 'noteRow') {
      amounts.set(row.key, sumOf(accounts.get(row.key)!));
    }
  }
  for (const row of rows) {
    if (row.kind === 'item') {
      const noteRows = (row.noteRows ?? []).reduce(
        (total, noteRow) => total + (amounts.get(noteRow.key) ?? 0),
        0,
      );
      amounts.set(row.key, sumOf(accounts.get(row.key)!) + noteRows);
    }
  }

  const sums = new Map(
    rows.flatMap(row =>
      row.kind === 'subtotal' || row.kind === 'total' ? [[row.key, row] as const] : [],
    ),
  );
  const pending = new Set<string>();
  const amountOf = (key: string): number => {
    const known = amounts.get(key);
    if (known !== undefined) {
      return known;
    }
    const sum = sums.get(key);
    // Validation refuses a sum that adds itself up; `pending` keeps a stored one from looping.
    if (!sum || pending.has(key)) {
      return 0;
    }
    pending.add(key);
    const total = sum.terms.reduce((acc, term) => acc + term.sign * amountOf(term.key), 0);
    pending.delete(key);
    amounts.set(key, total);
    return total;
  };
  for (const key of sums.keys()) {
    amountOf(key);
  }

  return { amounts, accounts, claims, movedByTemplate };
}
