import { Currency } from '../../../shared/enums.js';
import { roundToAgorot } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { lineKey, movedCostsKey, tripMovedBy } from './external-ids.helper.js';
import type { NetSuiteExpenseLine, NetSuiteExpenseReport } from './netsuite.helper.js';
import { isCostLine, isExcessLine, type NetSuitePostedLine } from './posted-lines.helper.js';

/**
 * What the records of a NetSuite account become in Accounter: expenses that employees paid, and
 * costs of a trip that the company paid. Pure: what was read is passed in, and nothing is written.
 */

/** Why a line of NetSuite was left out */
export type SkipReason =
  | 'NOT_APPROVED'
  | 'NO_DATE'
  | 'UNSUPPORTED_CURRENCY'
  | 'NO_AMOUNT'
  | 'COMPANY_PAID_OUTSIDE_A_TRIP'
  | 'SEVERAL_EMPLOYEES'
  | 'NO_TRAVELLER'
  | 'IN_BANK_ALREADY'
  | 'EXCESS_ALREADY'
  | 'BOOKS_CLOSED'
  | 'TRIP_TAX_CATEGORY_MISSING'
  | 'FAILED';

export type SkippedLine = {
  id: string;
  documentNumber: string | null;
  line: number;
  reason: SkipReason;
  detail: string | null;
};

/** What the line was for: an expense category of NetSuite, or the account it is booked on */
export type LineSubject = { categoryId: string | null; accountId: string | null; name: string };

/** What tells the type of expense of a line */
export type TypedLine = {
  subject: LineSubject;
  description: string | null;
  travelRecordId: string | null;
};

/** An expense an employee paid */
export type PlannedExpense = {
  /** see `lineKey` */
  id: string;
  line: number;
  subject: LineSubject;
  date: TimelessDateString;
  /** with VAT, in the currency it was spent in */
  amount: number;
  currency: Currency;
  vat: number | null;
  taxCodeId: string | null;
  description: string | null;
  travelRecordId: string | null;
};

/** The expenses of one employee in an expense report or a journal entry */
export type PlannedImport = {
  recordType: 'EXPENSE_REPORT' | 'JOURNAL_ENTRY';
  netsuiteId: string;
  number: string | null;
  /** the employee's NetSuite id */
  employeeId: string;
  date: TimelessDateString;
  currency: Currency;
  memo: string | null;
  expenses: PlannedExpense[];
};

/** What the company paid for a trip: a line of a bill, a credit, a card charge or an entry */
export type PlannedCost = {
  id: string;
  /**
   * what all costs share that one entry moved between accounts or companies, see `movedCostsKey`.
   * The entry says all of them each time
   */
  movedKey: string | null;
  line: number;
  subject: LineSubject;
  travelRecordId: string;
  date: TimelessDateString;
  /** positive for money spent, below 0 for what came back; without the VAT the business gets back */
  amount: number;
  currency: Currency;
  supplier: string | null;
  reference: string | null;
  description: string | null;
};

const ACCOUNTER_CURRENCIES = new Set<string>(Object.values(Currency));

export function isAccounterCurrency(code: string | null): code is Currency {
  return code !== null && ACCOUNTER_CURRENCIES.has(code);
}

/**
 * Statuses of an expense report that is in the books. Earlier ones (in progress, pending approval)
 * may still change, and rejected or voided reports are not expenses at all.
 */
const POSTED_STATUSES = new Set([
  'Approved by Accounting',
  'Approved (Overridden) by Accounting',
  'Payment In-Transit',
  'Payment In Transit',
  'Paid In Full',
]);

export function isPostedReport(report: Pick<NetSuiteExpenseReport, 'status'>): boolean {
  return report.status !== null && POSTED_STATUSES.has(report.status);
}

type Plan = { documents: PlannedImport[]; costs: PlannedCost[]; skipped: SkippedLine[] };

/** The expenses of an expense report, and what a company card paid for its trips */
export function planExpenseReport(
  report: NetSuiteExpenseReport,
  lines: readonly NetSuiteExpenseLine[],
  { localCurrency }: { localCurrency: Currency },
): Plan {
  const plan: Plan = { documents: [], costs: [], skipped: [] };
  const expenses: PlannedExpense[] = [];
  for (const [index, line] of lines.entries()) {
    const { externalId } = report;
    const id = lineKey({ id: line.id, transactionId: report.id, externalId }, index + 1);
    const skip = (reason: SkipReason, detail: string | null = null) =>
      plan.skipped.push({
        id,
        documentNumber: report.number,
        line: line.line,
        reason,
        detail,
      });
    if (!isPostedReport(report)) {
      skip('NOT_APPROVED', report.status);
      continue;
    }
    if (!line.date) {
      skip('NO_DATE');
      continue;
    }
    if (!isAccounterCurrency(line.currency)) {
      skip('UNSUPPORTED_CURRENCY', line.currency);
      continue;
    }
    if (!line.amount) {
      skip('NO_AMOUNT');
      continue;
    }
    const subject: LineSubject = {
      categoryId: line.categoryId,
      accountId: null,
      name: line.categoryName ?? 'NetSuite expense',
    };
    if (line.isCorporateCard || line.isNonReimbursable) {
      if (!line.travelRecordId) {
        skip('COMPANY_PAID_OUTSIDE_A_TRIP');
        continue;
      }
      plan.costs.push({
        id,
        movedKey: null,
        line: line.line,
        subject,
        travelRecordId: line.travelRecordId,
        date: line.date,
        amount: line.amount,
        currency: line.currency,
        supplier: null,
        reference: report.number,
        description: line.memo,
      });
      continue;
    }
    expenses.push({
      id,
      line: line.line,
      subject,
      date: line.date,
      amount: line.amount,
      currency: line.currency,
      vat: line.taxAmount !== 0 && line.currency === localCurrency ? line.taxAmount : null,
      taxCodeId: line.taxCodeId,
      description: line.memo,
      travelRecordId: line.travelRecordId,
    });
  }
  if (expenses.length > 0) {
    plan.documents.push({
      recordType: 'EXPENSE_REPORT',
      netsuiteId: report.id,
      number: report.number,
      employeeId: report.employeeId,
      date: report.date,
      currency: isAccounterCurrency(report.currency) ? report.currency : localCurrency,
      memo: report.memo,
      expenses,
    });
  }
  return plan;
}

/**
 * The expenses of a journal entry that owes employees on the payable account: its debit lines. An
 * entry that owes several employees says whose a line is by its Travel Record or by the name on the
 * line; one that says neither is left out rather than guessed.
 *
 * `lines` are all the posted lines of the one entry.
 */
export function planJournal(
  lines: readonly NetSuitePostedLine[],
  options: {
    payableAccountId: string;
    localCurrency: Currency;
    /** the employee of each Travel Record, both by NetSuite id */
    travellers: ReadonlyMap<string, string | null>;
  },
): Plan {
  const plan: Plan = { documents: [], costs: [], skipped: [] };
  const [entry] = lines;
  if (!entry) {
    return plan;
  }
  const owed = new Set(
    lines
      .filter(line => line.accountId === options.payableAccountId && line.foreignAmount < 0)
      .flatMap(line => line.entityId ?? []),
  );
  const byEmployee = new Map<string, PlannedExpense[]>();
  const costs = lines.filter(
    line => line.accountId !== options.payableAccountId && isCostLine(line),
  );
  for (const [index, line] of costs.entries()) {
    const id = lineKey(line, index + 1);
    const skip = (reason: SkipReason, detail: string | null = null) =>
      plan.skipped.push({
        id,
        documentNumber: line.transactionNumber,
        line: line.line,
        reason,
        detail,
      });
    if (!isAccounterCurrency(line.currency)) {
      skip('UNSUPPORTED_CURRENCY', line.currency);
      continue;
    }
    if (line.foreignAmount === 0) {
      skip('NO_AMOUNT');
      continue;
    }
    const traveller = line.travelRecordId ? options.travellers.get(line.travelRecordId) : null;
    const employeeId =
      owed.size === 1 ? [...owed][0]! : [traveller, line.entityId].find(id => !!id && owed.has(id));
    if (!employeeId) {
      skip('SEVERAL_EMPLOYEES');
      continue;
    }
    byEmployee.set(employeeId, [
      ...(byEmployee.get(employeeId) ?? []),
      {
        id,
        line: line.line,
        subject: {
          categoryId: null,
          accountId: line.accountId,
          name: line.accountName,
        },
        date: line.date,
        amount: roundToAgorot(line.foreignAmount + line.taxAmount),
        currency: line.currency,
        vat:
          line.taxAmount !== 0 && line.currency === options.localCurrency ? line.taxAmount : null,
        taxCodeId: null,
        description: line.memo ?? line.transactionMemo,
        travelRecordId: line.travelRecordId,
      },
    ]);
  }
  for (const [employeeId, expenses] of byEmployee) {
    plan.documents.push({
      recordType: 'JOURNAL_ENTRY',
      netsuiteId: entry.transactionId,
      number: entry.transactionNumber,
      employeeId,
      date: entry.date,
      currency: expenses[0]!.currency,
      memo: entry.transactionMemo,
      expenses,
    });
  }
  return plan;
}

/** Transactions whose lines are read through the expense report they belong to */
const READ_AS_REPORT = new Set(['ExpRept']);

/**
 * What the company paid for trips, from the posted lines that carry a Travel Record.
 *
 * What stands on the account of excess expenses is no cost to measure against the tax ceilings any
 * more: a person, or another business in Accounter, did that already. Whatever they took out of the
 * other accounts for it lowers the costs, so that nothing is counted as excess twice.
 */
export function planCosts(
  lines: readonly NetSuitePostedLine[],
  {
    leftOut,
    ownTripIds,
    excessAccountId,
  }: {
    /** transactions that are employee expenses, or that Accounter sent */
    leftOut: ReadonlySet<string>;
    /** the trips this business has: Accounter knows by itself what it moved off them */
    ownTripIds: ReadonlySet<string>;
    excessAccountId: string | null;
  },
): Pick<Plan, 'costs' | 'skipped'> {
  const costs: PlannedCost[] = [];
  const skipped: SkippedLine[] = [];
  const places = new Map<string, number>();
  for (const line of lines) {
    const movedTripId = tripMovedBy(line);
    if (
      !line.travelRecordId ||
      !isCostLine(line) ||
      READ_AS_REPORT.has(line.transactionType) ||
      (movedTripId ? ownTripIds.has(movedTripId) : leftOut.has(line.transactionId))
    ) {
      continue;
    }
    const place = (places.get(line.transactionId) ?? 0) + 1;
    places.set(line.transactionId, place);
    // an entry that moves costs has a line for each account
    const movedKey = movedCostsKey(line);
    const id = movedKey ? `${movedKey}:account-${line.accountId}` : lineKey(line, place);
    const skip = (reason: SkipReason, detail: string | null = null) =>
      skipped.push({
        id,
        documentNumber: line.transactionNumber,
        line: line.line,
        reason,
        detail,
      });
    if (!isAccounterCurrency(line.currency)) {
      skip('UNSUPPORTED_CURRENCY', line.currency);
      continue;
    }
    if (line.foreignAmount === 0) {
      skip('NO_AMOUNT');
      continue;
    }
    if (isExcessLine(line, excessAccountId)) {
      skip('EXCESS_ALREADY');
      continue;
    }
    const before = costs.find(cost => cost.id === id);
    if (before) {
      // somebody split the line in NetSuite
      before.amount = roundToAgorot(before.amount + line.foreignAmount);
      continue;
    }
    costs.push({
      id,
      movedKey,
      line: line.line,
      subject: {
        categoryId: null,
        accountId: line.accountId,
        name: line.accountName,
      },
      travelRecordId: line.travelRecordId,
      date: line.date,
      amount: line.foreignAmount,
      currency: line.currency,
      supplier: line.entityName,
      reference: line.transactionNumber,
      description: line.memo ?? line.transactionMemo,
    });
  }
  return { costs, skipped };
}

/** How far apart a bill and its payment may be to be the same money */
const SAME_PAYMENT_DAYS = 5;

/**
 * Whether the trip already has the money of this cost as a bank or card transaction. The books here
 * then count the transaction, and counting the bill as well would count it twice.
 */
export function isInBank(
  cost: Pick<PlannedCost, 'amount' | 'currency' | 'date'>,
  transactions: ReadonlyArray<{ amount: string | number; currency: string; date: string }>,
): boolean {
  const days = (value: string) => Date.parse(`${value.slice(0, 10)}T00:00:00Z`) / 86_400_000;
  return transactions.some(
    transaction =>
      transaction.currency === cost.currency &&
      Math.abs(Number(transaction.amount) + cost.amount) < 0.005 &&
      Math.abs(days(transaction.date) - days(cost.date)) <= SAME_PAYMENT_DAYS,
  );
}

/** A name nobody took: with a number after it, when somebody did */
export function freeName(name: string, taken: ReadonlySet<string>): string {
  let free = name;
  for (let number = 2; taken.has(free); number += 1) {
    free = `${name}-${number}`;
  }
  return free;
}
