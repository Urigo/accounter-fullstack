import type { TimelessDateString } from '../../../shared/types/index.js';
import type { SuiteQlRow } from '../../app-providers/netsuite/schemas.js';
import { date, requiredNumber, requiredText, suiteQlIds, text } from './suiteql.helper.js';

/**
 * What a line of a bank or a card seems to pay in NetSuite: a customer's open invoice, their open
 * order when they paid in advance, or an open bill of a vendor. A person still approves the match in
 * NetSuite; the hint only puts the right document in front of them, so where more than one fits
 * there is none: a wrong hint costs more than no hint.
 */

/** A document in NetSuite that money still has to come in or go out for */
export type OpenDocument = {
  id: string;
  number: string;
  date: TimelessDateString;
  /** the customer or the vendor */
  entityId: string;
  entityName: string;
  currency: string | null;
  /** what is left to pay of an invoice or a bill, and all of an order */
  amount: number;
};

/** A line of a statement, with its amount as a positive number */
export type StatementLine = {
  id: string;
  date: TimelessDateString;
  amount: number;
  /** what the bank says of it, and who Accounter thinks is on the other side */
  texts: ReadonlyArray<string | null>;
};

export type BankLineHint = {
  /** who paid, or who was paid, as NetSuite knows them */
  entity: { id: string; name: string; isCustomer: boolean };
  invoiceNumber: string | null;
  /** the order or the bill, in words: NetSuite's bank data has no field for either */
  document: string | null;
};

const customerDocuments = (
  subsidiaryId: string | null,
  { type, amount, where }: { type: 'CustInvc' | 'SalesOrd'; amount: string; where: string },
) => `
  SELECT t.id, t.tranid, TO_CHAR(t.trandate, 'YYYY-MM-DD') AS trandate, t.entity,
    BUILTIN.DF(t.entity) AS entityname, c.symbol AS currency, ${amount} AS amount
  FROM transactionline tl
  JOIN transaction t ON t.id = tl.transaction
  LEFT JOIN account a ON a.id = tl.expenseaccount
  LEFT JOIN currency c ON c.id = t.currency
  WHERE t.type = '${type}'
    AND t.voided = 'F'
    ${subsidiaryId ? `AND tl.subsidiary IN (${suiteQlIds([subsidiaryId])})` : ''}
    AND ${where}
  ORDER BY t.trandate, t.id`;

/** The invoices customers have not paid in full, of one subsidiary or of all that may be read */
export const openInvoicesQuery = (subsidiaryId: string | null) =>
  customerDocuments(subsidiaryId, {
    type: 'CustInvc',
    amount: 'tl.foreignamountunpaid',
    where: `t.posting = 'T' AND a.accttype = 'AcctRec' AND tl.foreignamountunpaid > 0`,
  });

/** The orders of customers that are not cancelled (C), billed (G) or closed (H) */
export const openOrdersQuery = (subsidiaryId: string | null) =>
  customerDocuments(subsidiaryId, {
    type: 'SalesOrd',
    amount: 't.foreigntotal',
    where: `tl.mainline = 'T' AND t.status NOT IN ('C', 'G', 'H')`,
  });

export function toOpenDocument(row: SuiteQlRow): OpenDocument {
  const id = requiredText(row, 'id');
  const entityId = requiredText(row, 'entity');
  return {
    id,
    number: text(row, 'tranid') ?? id,
    date: date(row, 'trandate'),
    entityId,
    entityName: text(row, 'entityname') ?? entityId,
    currency: text(row, 'currency'),
    amount: requiredNumber(row, 'amount'),
  };
}

/** Words of a company's name that say nothing about which company it is */
const COMMON_WORDS = new Set(['ltd', 'inc', 'llc', 'gmbh', 'the', 'and', 'company', 'בעמ', 'חברת']);

function wordsOf(value: string): string[] {
  return value
    .toLowerCase()
    .replaceAll(/["'״׳.]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(word => word.length > 2 && !COMMON_WORDS.has(word));
}

const wordsOn = ({ texts }: StatementLine) =>
  new Set(texts.flatMap(value => (value ? wordsOf(value) : [])));

const newestFirst = (lines: readonly StatementLine[]) =>
  lines.toSorted((a, b) => b.date.localeCompare(a.date));

const HALF_A_CENT = 0.005;

/**
 * The document each line pays in full: the one with exactly its amount, issued by then. Of several,
 * the one whose number or customer or vendor the bank names. A document is given to one line only,
 * the latest that fits: the ones before it paid earlier documents of the same amount.
 */
function paidInFull(
  lines: readonly StatementLine[],
  documents: readonly OpenDocument[],
): Map<string, OpenDocument> {
  const paid = new Map<string, OpenDocument>();
  const taken = new Set<string>();
  for (const line of newestFirst(lines)) {
    const fitting = documents.filter(
      ({ id, amount, date: issued }) =>
        !taken.has(id) && issued <= line.date && Math.abs(amount - line.amount) < HALF_A_CENT,
    );
    const words = wordsOn(line);
    const named = fitting.filter(({ number, entityName }) =>
      [...wordsOf(number), ...wordsOf(entityName)].some(word => words.has(word)),
    );
    const [found, another] = fitting.length === 1 ? fitting : named;
    if (found && !another) {
      taken.add(found.id);
      paid.set(line.id, found);
    }
  }
  return paid;
}

/**
 * The order each line may be an advance for. An advance is a part of the order, so its amount says
 * little: the bank has to give the order's number, or the customer's whole name when they have only
 * one order open that is large enough.
 */
function paidInAdvance(
  lines: readonly StatementLine[],
  orders: readonly OpenDocument[],
): Map<string, OpenDocument> {
  const paid = new Map<string, OpenDocument>();
  for (const line of lines) {
    const words = wordsOn(line);
    const isNamed = (value: string) => {
      const wanted = wordsOf(value);
      return wanted.length > 0 && wanted.every(word => words.has(word));
    };
    const fitting = orders.filter(
      ({ amount, date: ordered }) => ordered <= line.date && amount > line.amount - HALF_A_CENT,
    );
    const byNumber = fitting.filter(({ number }) => isNamed(number));
    const [found, another] =
      byNumber.length > 0 ? byNumber : fitting.filter(({ entityName }) => isNamed(entityName));
    if (found && !another) {
      paid.set(line.id, found);
    }
  }
  return paid;
}

const customerOf = ({ entityId, entityName }: OpenDocument): BankLineHint['entity'] => ({
  id: entityId,
  name: entityName,
  isCustomer: true,
});

/** What each line of a statement in one currency seems to pay, by the line's id */
export function bankLineHints(
  {
    receipts,
    payments,
  }: { receipts: readonly StatementLine[]; payments: readonly StatementLine[] },
  currency: string,
  open: {
    invoices: readonly OpenDocument[];
    orders: readonly OpenDocument[];
    bills: readonly OpenDocument[];
  },
): Map<string, BankLineHint> {
  const inCurrency = (documents: readonly OpenDocument[]) =>
    documents.filter(document => document.currency === currency);
  const hints = new Map<string, BankLineHint>();

  for (const [id, invoice] of paidInFull(receipts, inCurrency(open.invoices))) {
    hints.set(id, { entity: customerOf(invoice), invoiceNumber: invoice.number, document: null });
  }
  const others = receipts.filter(({ id }) => !hints.has(id));
  for (const [id, order] of paidInAdvance(others, inCurrency(open.orders))) {
    hints.set(id, {
      entity: customerOf(order),
      invoiceNumber: null,
      document: `Sales order ${order.number}`,
    });
  }
  for (const [id, bill] of paidInFull(payments, inCurrency(open.bills))) {
    hints.set(id, {
      entity: { id: bill.entityId, name: bill.entityName, isCustomer: false },
      invoiceNumber: null,
      document: `Bill ${bill.number} of ${bill.entityName}`,
    });
  }
  return hints;
}
