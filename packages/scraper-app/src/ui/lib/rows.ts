import type {
  ChangedTransaction,
  InsertedTransactionSummary,
  TxnType,
} from '../../shared/ws-protocol.js';
import { needsLedgerAttention } from './change-kinds.js';
import { capitalize, formatBankDate, joinWords, parseBankDate } from './format.js';
import type { TaskState } from './ws.js';

/** What one row of each kind is, in the lists of new and changed rows. */
export const ROW_KINDS: Record<TxnType, string> = {
  ils: 'Shekel account',
  foreign: 'Foreign currency',
  swift: 'SWIFT transfer',
  transferOrders: 'Transfer order',
  securitiesInfo: 'Security',
  securitiesTransactions: 'Securities trade',
  depositTaxEvents: 'Deposit tax',
  securityBalances: 'Holding',
};

/**
 * The lines a card company adds to its list to sum up a day or a billing. Accounter stores them
 * with the purchases and makes no transaction of them (`insert_creditcard_transaction_handler`).
 */
const CARD_TOTALS = new Set(['TOTAL FOR DATE', 'סך חיוב בש"ח:', 'סך חיוב ב-$:']);

function isCardTotal(row: InsertedTransactionSummary): boolean {
  return CARD_TOTALS.has((row.description ?? '').trim().replace(/\s+/g, ' '));
}

export type NewRows = {
  transactions: InsertedTransactionSummary[];
  /** Securities that are new on an account's list, which describes them and moves no money. */
  securities: InsertedTransactionSummary[];
  cardTotals: InsertedTransactionSummary[];
};

/** When a row happened, to sort by; before all others when it has no date. */
function timeOf(row: InsertedTransactionSummary): number {
  return (row.date && parseBankDate(row.date)?.getTime()) || 0;
}

/**
 * The rows a task stored, with the transactions apart from what is no transaction. The latest
 * comes first: they are uploaded account by account and kind by kind, each in its bank's order.
 */
export function newRowsOf(state: TaskState): NewRows {
  const rows: NewRows = { transactions: [], securities: [], cardTotals: [] };
  for (const row of state.insertedTransactions ?? []) {
    if (row.txnType === 'securitiesInfo') rows.securities.push(row);
    else if (isCardTotal(row)) rows.cardTotals.push(row);
    else rows.transactions.push(row);
  }
  rows.transactions.sort((a, b) => timeOf(b) - timeOf(a));
  return rows;
}

/** How many new transactions a task stored, in all its businesses or in one of them. */
export function countNewTransactions(state: TaskState, businessId?: string): number {
  const stored =
    businessId === undefined
      ? (state.inserted ?? 0)
      : (state.businesses?.find(b => b.id === businessId)?.inserted ?? 0);
  const { securities, cardTotals } = newRowsOf(state);
  const others = [...securities, ...cardTotals].filter(
    row => businessId === undefined || row.businessId === businessId,
  );
  return Math.max(0, stored - others.length);
}

/** Words a column name shortens, spelled out. */
const FIELD_WORDS: Record<string, string> = {
  desc: 'description',
  eng: 'English',
  heb: 'Hebrew',
  etf: 'ETF',
  id: 'ID',
  isin: 'ISIN',
  nis: 'in shekels',
  swift: 'SWIFT',
};

/** A changed column by a name a person would use: `value_date` is `Value date`. */
export function fieldLabel(field: string): string {
  const words = field
    .split('_')
    .map(word => FIELD_WORDS[word] ?? word)
    .join(' ');
  return capitalize(words);
}

/** A changed value as it is shown; null when there was none. */
export function fieldValue(field: string, value: string | null | undefined): string | null {
  if (value === null || value === undefined || value === '' || value === 'null') return null;
  return field.endsWith('_date') ? formatBankDate(value) : value;
}

export type ChangeGroup = {
  key: string;
  /** What changed, such as `Security: English symbol and symbol`. */
  title: string;
  rows: ChangedTransaction[];
};

/**
 * Changed rows sorted for reading: those whose built or locked ledger the change reaches first,
 * on their own, then the rest by what they are and which of their fields changed. A bank that
 * renames twenty funds makes one group of twenty, not twenty unrelated entries.
 */
export function groupChangedRows(rows: readonly ChangedTransaction[]): {
  attention: ChangedTransaction[];
  groups: ChangeGroup[];
} {
  const groups = new Map<string, ChangeGroup>();
  for (const row of rows) {
    if (needsLedgerAttention(row)) continue;
    const fields = row.changedFields.map(f => f.field).toSorted();
    const key = [row.txnType ?? '', ...fields].join('|');
    const group = groups.get(key);
    if (group) {
      group.rows.push(row);
      continue;
    }
    // A transfer's status is a code and its description: one change, not two.
    const names = new Set(
      fields.map(f => (f.startsWith('swift_status_') ? 'Transfer status' : fieldLabel(f))),
    );
    const what = joinWords([...names].map(lowerAfterFirst));
    groups.set(key, {
      key,
      title: row.txnType ? `${ROW_KINDS[row.txnType]}: ${lowerAfterFirst(what, 1)}` : what,
      rows: [row],
    });
  }
  return {
    attention: rows.filter(needsLedgerAttention),
    groups: [...groups.values()].toSorted((a, b) => b.rows.length - a.rows.length),
  };
}

/** Lowercases the first letter of a label that follows another, but not of a name or initials. */
function lowerAfterFirst(label: string, index: number): string {
  if (index === 0 || /^([A-Z]{2}|English|Hebrew)/.test(label)) return label;
  return label.charAt(0).toLowerCase() + label.slice(1);
}
