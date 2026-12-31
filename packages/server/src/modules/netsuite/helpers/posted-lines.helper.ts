import { roundToAgorot } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { SuiteQlRow } from '../../app-providers/netsuite/schemas.js';
import {
  isEntryFor,
  startOfEntryIds,
  tripMovedBy,
  type EntryPurpose,
} from './external-ids.helper.js';
import {
  date,
  flag,
  numeric,
  optionalDate,
  requiredText,
  statusName,
  STILL_OWED,
  suiteQlDate,
  suiteQlIds,
  text,
} from './suiteql.helper.js';

/** A line of a NetSuite transaction as it is in the books */
export type NetSuitePostedLine = {
  /** the transaction's internal id and the line id, e.g. `9001:1` */
  id: string;
  transactionId: string;
  line: number;
  /** NetSuite's transaction type, e.g. `Journal`, `VendBill`, `VendCred`, `ExpRept` */
  transactionType: string;
  /** the type as NetSuite names it, e.g. `Expense Report` */
  transactionTypeName: string;
  transactionNumber: string | null;
  /** what the system that made the transaction calls it */
  externalId: string | null;
  date: TimelessDateString;
  status: string | null;
  /** false while the transaction waits for an approval: it is not in the books yet */
  isPosted: boolean;
  /** whose line it is: the vendor or employee of the line, or else of the transaction */
  entityId: string | null;
  entityName: string | null;
  accountId: string;
  accountNumber: string | null;
  accountName: string;
  accountType: string;
  memo: string | null;
  transactionMemo: string | null;
  /** the Travel Record of the line (Israeli localization) */
  travelRecordId: string | null;
  /** in the currency of the subsidiary's books */
  debit: number;
  credit: number;
  /** in the currency of the transaction, positive for a debit, without the line's tax */
  foreignAmount: number;
  /** the tax on the line, in the currency of the transaction */
  taxAmount: number;
  currency: string | null;
  exchangeRate: number | null;
  isTaxLine: boolean;
  subsidiaryId: string | null;
  subsidiaryName: string | null;
};

/** The primary accounting book has this id in every account */
const PRIMARY_BOOK = 1;

const LINES = `
  SELECT t.id AS transaction, tl.id AS line, t.type, BUILTIN.DF(t.type) AS typename, t.tranid,
    t.externalid, TO_CHAR(t.trandate, 'YYYY-MM-DD') AS trandate, BUILTIN.DF(t.status) AS status,
    tal.posting,
    tl.entity, BUILTIN.DF(tl.entity) AS entityname, t.entity AS headerentity,
    BUILTIN.DF(t.entity) AS headerentityname, a.id AS account, a.acctnumber,
    a.accountsearchdisplaynamecopy AS accountname, a.accttype, tl.memo, t.memo AS headermemo,
    tl.custcol_il_travel AS travel, tal.debit, tal.credit, tl.foreignamount, tl.tax1amt,
    c.symbol AS currency, t.exchangerate, tl.taxline, tl.subsidiary,
    BUILTIN.DF(tl.subsidiary) AS subsidiaryname
  FROM transactionline tl
  JOIN transaction t ON t.id = tl.transaction
  JOIN transactionaccountingline tal
    ON tal.transaction = tl.transaction AND tal.transactionline = tl.id
  JOIN account a ON a.id = tal.account
  LEFT JOIN currency c ON c.id = t.currency
  WHERE tal.accountingbook = ${PRIMARY_BOOK}
    AND t.voided = 'F'`;

const POSTED_LINES = `${LINES}
    AND tal.posting = 'T'`;

/** The entries Accounter made for a purpose: those of one trip, or all of them */
function areEntriesFor(purpose: EntryPurpose, tripId?: string): string {
  return `t.externalid LIKE '${startOfEntryIds(purpose, tripId)}%'`;
}

/** The posted lines with a Travel Record, of transactions dated within the range */
export function travelLinesQuery(fromDate: string, toDate: string): string {
  return `${POSTED_LINES}
    AND tl.custcol_il_travel IS NOT NULL
    AND t.trandate >= ${suiteQlDate(fromDate)}
    AND t.trandate <= ${suiteQlDate(toDate)}
  ORDER BY t.trandate, t.id, tl.id`;
}

/**
 * The posted lines of these Travel Records, whatever their date. The entries that Accounter made to
 * move the costs of a trip are there also while they wait for an approval: they only say where the
 * costs go, and one that was left out would be missed in the next one.
 */
export function linesOfTravelRecordsQuery(travelRecordIds: readonly string[]): string {
  return `${LINES}
    AND tl.custcol_il_travel IN (${suiteQlIds(travelRecordIds)})
    AND (
      tal.posting = 'T'
      OR (
        t.type = 'Journal'
        AND t.status = 'A'
        AND (${areEntriesFor('EXCESS')} OR ${areEntriesFor('RECHARGE')})
      )
    )
  ORDER BY t.trandate, t.id, tl.id`;
}

/**
 * What a travel report reads: the lines of trips, the lines of expense reports, and the lines on
 * accounts that only trips use, so that a trip somebody forgot to choose does not go unnoticed
 */
export function travelReportLinesQuery(
  fromDate: string,
  toDate: string,
  travelAccountIds: readonly string[],
): string {
  const onTravelAccounts =
    travelAccountIds.length > 0 ? ` OR a.id IN (${suiteQlIds(travelAccountIds)})` : '';
  return `${POSTED_LINES}
    AND (tl.custcol_il_travel IS NOT NULL OR t.type = 'ExpRept'${onTravelAccounts})
    AND t.trandate >= ${suiteQlDate(fromDate)}
    AND t.trandate <= ${suiteQlDate(toDate)}
  ORDER BY t.trandate, t.id, tl.id`;
}

/** The transactions Accounter made under these external ids */
export function transactionsByExternalIdQuery(externalIds: readonly string[]): string {
  if (externalIds.length === 0 || !externalIds.every(id => /^[\w-]+$/.test(id))) {
    throw new Error('An external id of Accounter has only letters, digits and hyphens');
  }
  const wanted = externalIds.map(id => `'${id}'`).join(', ');
  return `SELECT t.id, t.externalid, t.voided FROM transaction t WHERE t.externalid IN (${wanted})`;
}

/** An entry that Accounter made to move the costs of a trip */
export type NetSuiteTripEntry = {
  id: string;
  number: string | null;
  externalId: string;
  isVoided: boolean;
};

/** Every entry that Accounter made to move the costs of a trip, also those that were voided */
export function entriesOfTripQuery(tripId: string): string {
  if (!/^[\da-f-]+$/.test(tripId)) {
    throw new Error('The id of a business trip has only hexadecimal digits and hyphens');
  }
  return `
  SELECT t.id, t.tranid, t.externalid, t.voided
  FROM transaction t
  WHERE ${areEntriesFor('EXCESS', tripId)}
    OR ${areEntriesFor('RECHARGE', tripId)}
  ORDER BY t.id`;
}

export function toTripEntry(row: SuiteQlRow): NetSuiteTripEntry {
  return {
    id: requiredText(row, 'id'),
    number: text(row, 'tranid'),
    externalId: requiredText(row, 'externalid'),
    isVoided: flag(row, 'voided'),
  };
}

/** Every line of the journal entries within the range that credit the given payable account */
export function payableJournalLinesQuery(
  payableAccountId: string,
  fromDate: string,
  toDate: string,
): string {
  return `${POSTED_LINES}
    AND t.type = 'Journal'
    AND t.trandate >= ${suiteQlDate(fromDate)}
    AND t.trandate <= ${suiteQlDate(toDate)}
    AND t.id IN (
      SELECT payable.transaction
      FROM transactionline payable
      WHERE payable.expenseaccount = ${suiteQlIds([payableAccountId])}
        AND payable.entity IS NOT NULL
        AND payable.foreignamount < 0
    )
  ORDER BY t.trandate, t.id, tl.id`;
}

/** `7010 Travel: Hotels` is the account `Travel: Hotels` */
function withoutNumber(name: string, number: string | null): string {
  return number && name.startsWith(number) ? name.slice(number.length).trim() || name : name;
}

export function toPostedLine(row: SuiteQlRow): NetSuitePostedLine {
  const transactionId = requiredText(row, 'transaction');
  const line = numeric(row, 'line') ?? 0;
  return {
    id: `${transactionId}:${line}`,
    transactionId,
    line,
    transactionType: requiredText(row, 'type'),
    transactionTypeName: text(row, 'typename') ?? requiredText(row, 'type'),
    transactionNumber: text(row, 'tranid'),
    externalId: text(row, 'externalid'),
    date: date(row, 'trandate'),
    status: statusName(row, 'status'),
    isPosted: flag(row, 'posting'),
    entityId: text(row, 'entity') ?? text(row, 'headerentity'),
    entityName: text(row, 'entityname') ?? text(row, 'headerentityname'),
    accountId: requiredText(row, 'account'),
    accountNumber: text(row, 'acctnumber'),
    accountName: withoutNumber(
      text(row, 'accountname') ?? requiredText(row, 'account'),
      text(row, 'acctnumber'),
    ),
    accountType: requiredText(row, 'accttype'),
    memo: text(row, 'memo'),
    transactionMemo: text(row, 'headermemo'),
    travelRecordId: text(row, 'travel'),
    debit: numeric(row, 'debit') ?? 0,
    credit: numeric(row, 'credit') ?? 0,
    foreignAmount: numeric(row, 'foreignamount') ?? 0,
    taxAmount: numeric(row, 'tax1amt') ?? 0,
    currency: text(row, 'currency'),
    exchangeRate: numeric(row, 'exchangerate'),
    isTaxLine: flag(row, 'taxline'),
    subsidiaryId: text(row, 'subsidiary'),
    subsidiaryName: text(row, 'subsidiaryname'),
  };
}

/** The accounts a cost is paid from or owed on. A line on one of them is not the cost itself */
const SETTLEMENT_ACCOUNT_TYPES = new Set(['AcctPay', 'AcctRec', 'Bank', 'CredCard']);

/** Whether the line is a cost, rather than its tax or the account that paid for it */
export function isCostLine(line: NetSuitePostedLine): boolean {
  return !line.isTaxLine && !SETTLEMENT_ACCOUNT_TYPES.has(line.accountType);
}

/**
 * Whether the line says what the trip cost by now: it is in the books, or it moves costs that this
 * very trip has and only waits for an approval. What another business charges is no cost before then.
 */
export function countsFor(tripId: string | null, line: NetSuitePostedLine): boolean {
  return line.isPosted || (tripId !== null && tripMovedBy(line) === tripId);
}

/** What the line of an entry between companies says that takes the excess of a trip along */
export const EXCESS_LINE_MEMO = 'Excess expenses';

/**
 * Whether the line is the part of a trip above the tax ceilings, which was measured already: on the
 * account this business has for it, or wherever another business in Accounter put it
 */
export function isExcessLine(line: NetSuitePostedLine, excessAccountId: string | null): boolean {
  return (
    line.accountId === excessAccountId ||
    (isEntryFor('EXCESS', line) && line.foreignAmount > 0) ||
    (isEntryFor('RECHARGE', line) && line.memo === EXCESS_LINE_MEMO)
  );
}

/** A line's cost in the currency of its books; a credit takes away from it */
export function costOf(line: Pick<NetSuitePostedLine, 'debit' | 'credit'>): number {
  return line.debit - line.credit;
}

/** What the lines cost on each account; one where it comes to nothing is left out */
export function costsByAccount(
  lines: readonly NetSuitePostedLine[],
): Array<{ accountId: string; amount: number }> {
  return [...Map.groupBy(lines.filter(isCostLine), line => line.accountId)]
    .map(([accountId, own]) => ({
      accountId,
      amount: roundToAgorot(own.reduce((sum, line) => sum + costOf(line), 0)),
    }))
    .filter(({ amount }) => amount !== 0);
}

/** Where an expense report or a journal entry stands in NetSuite */
export type NetSuiteTransactionState = {
  id: string;
  number: string | null;
  status: string | null;
  /** whether it is in the books: an expense report is not until accounting approved it */
  isPosted: boolean;
  isVoided: boolean;
  /** the day everyone it owes was paid in full */
  closedOn: TimelessDateString | null;
  currency: string | null;
  date: TimelessDateString;
  dueDate: TimelessDateString | null;
  /** what it owes to whom, in its own currency, by the NetSuite id of the vendor or employee */
  balances: ReadonlyMap<string, Balance>;
};

type Balance = { total: number; open: number; lastPaidOn: TimelessDateString | null };

export function transactionStatesQuery(ids: readonly string[]): string {
  const wanted = suiteQlIds(ids);
  return `
  SELECT t.id, t.tranid, BUILTIN.DF(t.status) AS status, t.posting, t.voided,
    TO_CHAR(t.trandate, 'YYYY-MM-DD') AS trandate, TO_CHAR(t.duedate, 'YYYY-MM-DD') AS duedate,
    TO_CHAR(t.closedate, 'YYYY-MM-DD') AS closedate, c.symbol AS currency,
    COALESCE(tl.entity, t.entity) AS entity,
    SUM(ABS(tl.foreignamount)) AS total, SUM(${STILL_OWED}) AS unpaid,
    TO_CHAR(MAX(payment.paidon), 'YYYY-MM-DD') AS lastpaidon
  FROM transaction t
  LEFT JOIN transactionline tl
    ON tl.transaction = t.id AND tl.accountinglinetype = 'ACCOUNTSPAYABLE'
  LEFT JOIN (
    SELECT link.previousdoc, link.previousline, MAX(link.nextdate) AS paidon
    FROM nexttransactionlinelink link
    WHERE link.previousdoc IN (${wanted})
      AND link.linktype = 'Payment'
      AND link.foreignamount > 0
    GROUP BY link.previousdoc, link.previousline
  ) payment ON payment.previousdoc = tl.transaction AND payment.previousline = tl.id
  LEFT JOIN currency c ON c.id = t.currency
  WHERE t.id IN (${wanted})
  GROUP BY t.id, t.tranid, BUILTIN.DF(t.status), t.posting, t.voided, t.trandate, t.duedate,
    t.closedate, c.symbol, COALESCE(tl.entity, t.entity)`;
}

/** The query gives a row for everyone a transaction owes */
export function toTransactionStates(
  rows: readonly SuiteQlRow[],
): Map<string, NetSuiteTransactionState> {
  const states = new Map<string, NetSuiteTransactionState>();
  for (const [id, transaction] of Map.groupBy(rows, row => requiredText(row, 'id'))) {
    const [row] = transaction as [SuiteQlRow];
    const balances = new Map<string, Balance>();
    for (const owed of transaction) {
      const entity = text(owed, 'entity');
      const total = numeric(owed, 'total');
      if (entity && total !== null) {
        balances.set(entity, {
          total,
          open: numeric(owed, 'unpaid') ?? total,
          lastPaidOn: optionalDate(owed, 'lastpaidon'),
        });
      }
    }
    states.set(id, {
      id,
      number: text(row, 'tranid'),
      status: statusName(row, 'status'),
      isPosted: flag(row, 'posting'),
      isVoided: flag(row, 'voided'),
      closedOn: optionalDate(row, 'closedate'),
      currency: text(row, 'currency'),
      date: date(row, 'trandate'),
      dueDate: optionalDate(row, 'duedate'),
      balances,
    });
  }
  return states;
}

/**
 * How many receipts the detailed VAT file (PCN874) counts a document as. NetSuite fills it in from
 * this field of the Israeli localization, and takes a document without it for one receipt.
 */
export function receiptCountsQuery(ids: readonly string[]): string {
  return `
  SELECT t.id, t.custbody_il_inv_quantity_for_vat AS receipts
  FROM transaction t
  WHERE t.id IN (${suiteQlIds(ids)})`;
}

export function toReceiptCounts(rows: readonly SuiteQlRow[]): Map<string, number> {
  return new Map(rows.map(row => [requiredText(row, 'id'), numeric(row, 'receipts') ?? 1]));
}

/** The day someone was paid all that the transaction owed them, or null while it still owes them */
export function paidOn(
  state: NetSuiteTransactionState,
  entityId: string,
): TimelessDateString | null {
  const balance = state.balances.get(entityId);
  if (!state.isPosted || state.isVoided || !balance?.total || balance.open !== 0) {
    return null;
  }
  return balance.lastPaidOn ?? state.closedOn ?? state.date;
}
