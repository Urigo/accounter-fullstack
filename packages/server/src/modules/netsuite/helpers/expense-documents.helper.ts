import type { Currency } from '../../../shared/enums.js';
import {
  addDaysToTimelessDate,
  addMonthsToTimelessDate,
  endOfTimelessMonth,
  maxTimelessDate,
  minTimelessDate,
  roundToAgorot,
  startOfTimelessMonth,
} from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { NetSuiteRecordBody } from '../../app-providers/netsuite/netsuite-client.provider.js';
import { netSuiteCountryId } from './netsuite-countries.helper.js';
import { EXCESS_LINE_MEMO } from './posted-lines.helper.js';

/**
 * What approved employee expenses look like in NetSuite: which expense reports or journal entries
 * they become, and the records that are sent. Pure: everything it needs is passed in.
 */

export type NetSuiteExpenseTarget = 'EXPENSE_REPORT' | 'JOURNAL_ENTRY';
export type NetSuiteDueRule = 'SAME_DAY' | 'NET_DAYS' | 'NEXT_MONTH_DAY';
export type NetSuitePayIn = 'LOCAL' | 'SPENT';

type ExpenseToSend = {
  id: string;
  employeeId: string;
  businessTripId: string | null;
  date: TimelessDateString;
  currency: Currency;
};

export type PlannedDocument = {
  employeeId: string;
  businessTripId: string | null;
  /** the currency the employee is paid back in */
  currency: Currency;
  date: TimelessDateString;
  dueDate: TimelessDateString;
  /** by the day of the expense */
  expenseIds: string[];
};

/** The day the business pays a document of the given day */
export function dueDateOf(
  date: TimelessDateString,
  rule: NetSuiteDueRule,
  value: number | null,
): TimelessDateString {
  switch (rule) {
    case 'SAME_DAY':
      return date;
    case 'NET_DAYS':
      return addDaysToTimelessDate(date, value ?? 0);
    case 'NEXT_MONTH_DAY': {
      const nextMonth = addMonthsToTimelessDate(startOfTimelessMonth(date), 1);
      return minTimelessDate(
        addDaysToTimelessDate(nextMonth, Math.max((value ?? 1) - 1, 0)),
        endOfTimelessMonth(nextMonth),
      )!;
    }
  }
}

/**
 * The documents that approved expenses are sent in: one for each employee and trip, with everything
 * the employee spent on it, and one for what they spent outside a trip. Never one for each small
 * expense. An employee who is paid back in the currency they spent gets one for each currency.
 */
export function planDocuments(
  expenses: readonly ExpenseToSend[],
  options: {
    localCurrency: Currency;
    payIn: NetSuitePayIn;
    dueRule: NetSuiteDueRule;
    dueValue: number | null;
    /** the day of every document; by default the day of its last expense */
    date?: TimelessDateString | null;
  },
): PlannedDocument[] {
  const groups = new Map<string, ExpenseToSend[]>();
  for (const expense of [...expenses].sort((a, b) => a.date.localeCompare(b.date))) {
    const currency = options.payIn === 'SPENT' ? expense.currency : options.localCurrency;
    const key = [expense.employeeId, expense.businessTripId ?? '', currency].join('|');
    groups.set(key, [...(groups.get(key) ?? []), expense]);
  }
  return [...groups.values()].map(group => {
    const [first] = group;
    const date = options.date ?? group.at(-1)!.date;
    return {
      employeeId: first!.employeeId,
      businessTripId: first!.businessTripId,
      currency: options.payIn === 'SPENT' ? first!.currency : options.localCurrency,
      date,
      dueDate: dueDateOf(date, options.dueRule, options.dueValue),
      expenseIds: group.map(expense => expense.id),
    };
  });
}

/** One expense as a line of a NetSuite document */
export type DocumentLine = {
  date: TimelessDateString;
  memo: string;
  categoryId: string | null;
  accountId: string | null;
  taxCodeId: string | null;
  travelRecordId: string | null;
  hasReceipt: boolean;
  /** what was spent, VAT included; negative for money that came back to the employee */
  spent: { amount: number; currencyId: string };
  /** from the currency spent to the currency of the document */
  rate: number;
  /** the VAT to deduct, in the currency of the document */
  vat: number;
};

/** NetSuite keeps exchange rates with up to 8 digits after the point */
function roundRate(rate: number): number {
  return Math.round(rate * 1e8) / 1e8;
}

/** The exchange rate an employee is paid back at: the published one with the business's markup */
export function reimbursementRate(publishedRate: number, markupPercent: number): number {
  return publishedRate === 1 ? 1 : roundRate(publishedRate * (1 + markupPercent / 100));
}

/** What the line owes the employee, in the currency of the document */
export function lineTotal(line: Pick<DocumentLine, 'spent' | 'rate'>): number {
  return roundToAgorot(line.spent.amount * line.rate);
}

const ref = (id: string) => ({ id });
const optionalRef = (field: string, id: string | null | undefined) =>
  id ? { [field]: ref(id) } : {};

/**
 * The tax of a line. Without a tax code NetSuite takes the default one of the category. With one,
 * the tax is always written out, even when it is 0: NetSuite would otherwise add the tax of the
 * code on top of what the employee paid.
 */
function taxFields(line: DocumentLine, total: number): NetSuiteRecordBody {
  return line.taxCodeId ? { taxCode: ref(line.taxCodeId), tax1Amt: line.vat, grossAmt: total } : {};
}

/**
 * How many receipts with VAT a document holds. NetSuite's detailed VAT file counts the document as
 * that many invoices, and as a single one when nobody says. Its form has to have the field.
 */
export const RECEIPT_COUNT_FIELD = 'custbody_il_inv_quantity_for_vat';

function receiptCount(lines: readonly DocumentLine[]): NetSuiteRecordBody {
  // empty when there is none, for a document that had some when it was sent before
  return { [RECEIPT_COUNT_FIELD]: lines.filter(line => line.vat !== 0).length || null };
}

/** What a bookkeeper should look at although NetSuite has the document; null when all is well */
export function documentWarning({
  receipts_sent: sent,
  receipts_kept: kept,
}: {
  receipts_sent: number | null;
  /** null until it was read back */
  receipts_kept: number | null;
}): string | null {
  return sent !== null && kept !== null && kept !== sent
    ? `This record has ${sent} receipts with VAT, but the detailed VAT file of NetSuite counts ${kept}. Choose the Israeli form in the NetSuite settings and send the record again, or correct "IL Invoice Quantity for VAT" on the record in NetSuite`
    : null;
}

export function expenseReportBody(params: {
  employeeId: string;
  payableAccountId: string | null;
  subsidiaryId: string | null;
  formId: string | null;
  currencyId: string;
  date: TimelessDateString;
  dueDate: TimelessDateString;
  memo: string;
  /** whether it goes straight into NetSuite's books, or waits for its accounting approval */
  approve: boolean;
  lines: readonly DocumentLine[];
}): NetSuiteRecordBody {
  return {
    ...optionalRef('customForm', params.formId),
    entity: ref(params.employeeId),
    ...optionalRef('subsidiary', params.subsidiaryId),
    ...optionalRef('account', params.payableAccountId),
    tranDate: params.date,
    duedate: params.dueDate,
    memo: params.memo,
    ...receiptCount(params.lines),
    usemulticurrency: true,
    expensereportcurrency: ref(params.currencyId),
    // the manager and the bookkeeper approved it in Accounter
    complete: true,
    supervisorapproval: true,
    accountingapproval: params.approve,
    expense: {
      items: params.lines.map(line => {
        const total = lineTotal(line);
        return {
          ...optionalRef('category', line.categoryId),
          ...(line.categoryId ? {} : optionalRef('expenseaccount', line.accountId)),
          expensedate: line.date,
          currency: ref(line.spent.currencyId),
          foreignamount: roundToAgorot(line.spent.amount - line.vat),
          exchangerate: line.rate,
          amount: roundToAgorot(total - line.vat),
          ...taxFields(line, total),
          memo: line.memo,
          receipt: line.hasReceipt,
          ...optionalRef('custcol_il_travel', line.travelRecordId),
        };
      }),
    },
  };
}

/** A line of a journal entry: a positive amount is a debit, a negative one a credit */
function journalAmount(amount: number): NetSuiteRecordBody {
  return amount < 0 ? { credit: -amount } : { debit: amount };
}

/** An entry that debits each expense, and owes the employee the total on the payable account */
export function expenseJournalBody(params: {
  employeeId: string;
  payableAccountId: string;
  subsidiaryId: string;
  formId: string | null;
  currencyId: string;
  date: TimelessDateString;
  memo: string;
  approve: boolean;
  lines: readonly DocumentLine[];
}): NetSuiteRecordBody {
  const total = roundToAgorot(params.lines.reduce((sum, line) => sum + lineTotal(line), 0));
  return {
    ...optionalRef('customForm', params.formId),
    subsidiary: ref(params.subsidiaryId),
    currency: ref(params.currencyId),
    tranDate: params.date,
    memo: params.memo,
    ...receiptCount(params.lines),
    approved: params.approve,
    line: {
      items: [
        ...params.lines.map(line => {
          const gross = lineTotal(line);
          return {
            ...optionalRef('account', line.accountId),
            ...journalAmount(roundToAgorot(gross - line.vat)),
            ...taxFields(line, gross),
            memo: line.memo,
            ...optionalRef('custcol_il_travel', line.travelRecordId),
          };
        }),
        {
          account: ref(params.payableAccountId),
          ...journalAmount(-total),
          entity: ref(params.employeeId),
          memo: params.memo,
        },
      ],
    },
  };
}

/**
 * An entry that moves the part of a trip's cost that is over the ceilings out of the accounts it
 * was booked on, to the account of excess expenses.
 */
export function excessJournalBody(params: {
  excessAccountId: string;
  subsidiaryId: string;
  formId: string | null;
  currencyId: string;
  date: TimelessDateString;
  memo: string;
  approve: boolean;
  travelRecordId: string | null;
  parts: ReadonlyArray<{ accountId: string; amount: number; memo: string }>;
}): NetSuiteRecordBody {
  const total = roundToAgorot(params.parts.reduce((sum, part) => sum + part.amount, 0));
  const travel = optionalRef('custcol_il_travel', params.travelRecordId);
  return {
    ...optionalRef('customForm', params.formId),
    subsidiary: ref(params.subsidiaryId),
    currency: ref(params.currencyId),
    tranDate: params.date,
    memo: params.memo,
    approved: params.approve,
    line: {
      items: [
        {
          account: ref(params.excessAccountId),
          ...journalAmount(total),
          memo: params.memo,
          ...travel,
        },
        ...params.parts.map(part => ({
          account: ref(part.accountId),
          ...journalAmount(-roundToAgorot(part.amount)),
          memo: part.memo,
          ...travel,
        })),
      ],
    },
  };
}

/** The account one company owes another on, with how the line says which one that is */
export type GroupBalance = {
  accountId: string;
  /** on a receivable or a payable account: the customer or the vendor that stands for the other company */
  entityId: string | null;
  /** on an account that is marked for elimination: the other company itself. NetSuite refuses it on any other */
  companyId: string | null;
};

/**
 * An entry between two companies that takes the costs of a trip out of the books of one, and puts
 * them in the books of the other on the same accounts. The other company then owes the first one
 * what they come to.
 */
export function rechargeJournalBody(params: {
  subsidiaryId: string;
  companyId: string;
  currencyId: string;
  date: TimelessDateString;
  memo: string;
  approve: boolean;
  travelRecordId: string;
  /** in the currency of the first company's books; negative for money that came back */
  costs: ReadonlyArray<{
    accountId: string;
    amount: number;
    /** above the tax ceilings, so that the other company does not measure it again */
    isExcess: boolean;
  }>;
  /** in the books of the first company, and in those of the other one */
  receivable: GroupBalance;
  payable: GroupBalance;
}): NetSuiteRecordBody {
  const { costs, memo } = params;
  const total = roundToAgorot(costs.reduce((sum, cost) => sum + cost.amount, 0));
  const inBooks = (subsidiaryId: string, sign: 1 | -1, balance: GroupBalance) => [
    ...costs.map(cost => ({
      lineSubsidiary: ref(subsidiaryId),
      account: ref(cost.accountId),
      ...journalAmount(sign * cost.amount),
      memo: cost.isExcess ? EXCESS_LINE_MEMO : memo,
      custcol_il_travel: ref(params.travelRecordId),
    })),
    // costs that cancel each other out leave nothing to owe
    ...(total === 0
      ? []
      : [
          {
            lineSubsidiary: ref(subsidiaryId),
            account: ref(balance.accountId),
            ...journalAmount(-sign * total),
            ...optionalRef('entity', balance.entityId),
            ...optionalRef('dueToFromSubsidiary', balance.companyId),
            memo,
          },
        ]),
  ];
  return {
    subsidiary: ref(params.subsidiaryId),
    toSubsidiaries: { items: [ref(params.companyId)] },
    currency: ref(params.currencyId),
    tranDate: params.date,
    memo,
    approved: params.approve,
    line: {
      items: [
        ...inBooks(params.subsidiaryId, -1, params.receivable),
        ...inBooks(params.companyId, 1, params.payable),
      ],
    },
  };
}

/** One traveller's trip, as a Travel Record of the Israeli localization */
export function travelRecordBody(params: {
  name: string;
  employeeId: string;
  /** ISO 3166-1 alpha-3, as Accounter keeps countries */
  countryCode: string | null;
  city: string | null;
  fromDate: TimelessDateString | null;
  toDate: TimelessDateString | null;
  comments: string | null;
}): NetSuiteRecordBody {
  return {
    name: params.name,
    custrecord_travel_employee_name: ref(params.employeeId),
    ...optionalRef('custrecord_travel_destination_country', netSuiteCountryId(params.countryCode)),
    custrecord_travel_destination_city: params.city,
    custrecord_travel_from_date: params.fromDate,
    custrecord_travel_to_date: params.toDate,
    custrecord_travel_free_text: params.comments ?? params.name,
  };
}

/** The first and last day of a document's expenses, for its memo: `2026-05-03 – 2026-05-28` */
export function periodOf(dates: readonly TimelessDateString[]): string {
  const from = minTimelessDate(...dates);
  const to = maxTimelessDate(...dates);
  return from === to ? (from ?? '') : `${from} – ${to}`;
}
