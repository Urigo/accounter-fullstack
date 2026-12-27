import type { StatementItemRow, StatementRow } from './settings.helper.js';
import type { ClaimingRow, StatementClaims } from './statements-claims.helper.js';

/**
 * The exact amount of every row of a statement for one date or year
 * (`docs/financial-statements/spec.md`, "How an amount is computed", steps 3 to 6). Amounts are
 * whole agorot.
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
};

/** A sum of the ledger (credit less debit) as an amount that is positive on `side`. */
const oriented = (sum: number, side: StatementItemRow['side']): number =>
  side === 'credit' || sum === 0 ? sum : -sum;

const sumOf = (list: readonly AccountAmount[]): number =>
  list.reduce((total, { amount }) => total + amount, 0);

/**
 * @param sumOfAccount the account's sum in agorot, credit less debit: its balance at the date for
 *   a balance sheet, its movement in the year for a profit and loss
 */
export function computeStatementAmounts(
  rows: readonly StatementRow[],
  claimingRows: readonly ClaimingRow[],
  claims: StatementClaims,
  sumOfAccount: (accountId: string) => number,
): StatementAmounts {
  const claimingByKey = new Map(claimingRows.map(row => [row.key, row]));
  const accounts = new Map<string, AccountAmount[]>(claimingRows.map(row => [row.key, []]));

  for (const [accountId, rowKey] of claims.rowOf) {
    const sum = sumOfAccount(accountId);
    const row = claimingByKey.get(rowKey);
    if (!row || sum === 0) {
      continue;
    }
    let target = row;
    let amount = oriented(sum, row.side);
    // An account on the other side of its row moves to the row named for that, once: the target's
    // own `splitBySignTo` is not followed.
    const other = amount < 0 && row.splitBySignTo ? claimingByKey.get(row.splitBySignTo) : null;
    if (other) {
      target = other;
      amount = oriented(sum, other.side);
    }
    accounts.get(target.key)!.push({ accountId, amount });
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

  return { amounts, accounts };
}
