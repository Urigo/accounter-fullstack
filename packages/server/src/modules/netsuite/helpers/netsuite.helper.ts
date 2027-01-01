import { countryCodeFromName } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { ExpenseReportLine, SuiteQlRow } from '../../app-providers/netsuite/schemas.js';
import { countryOfNetSuiteId } from './netsuite-countries.helper.js';
import {
  date,
  flag,
  isStrictDate,
  optionalDate,
  requiredNumber,
  requiredText,
  statusName,
  suiteQlDate,
  suiteQlIds,
  text,
} from './suiteql.helper.js';

export type NetSuiteSubsidiary = {
  id: string;
  name: string;
  countryCode: string | null;
  currency: string | null;
  /** the subsidiary above it, which the integration role may not see */
  parentId: string | null;
  isElimination: boolean;
};

export type NetSuiteEmployee = {
  id: string;
  name: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  subsidiaryId: string | null;
  /** the internal id of the employee who approves their expenses */
  supervisorId: string | null;
  isInactive: boolean;
};

export type NetSuiteExpenseCategory = {
  id: string;
  name: string;
  description: string | null;
  accountId: string | null;
  accountName: string | null;
  /** the subsidiaries that can use it; NetSuite refuses it from any other */
  subsidiaryIds: string[];
  isInactive: boolean;
};

export type NetSuiteExpenseReport = {
  id: string;
  number: string | null;
  date: TimelessDateString;
  employeeId: string;
  employeeName: string | null;
  subsidiaryId: string | null;
  currency: string | null;
  total: number;
  memo: string | null;
  status: string | null;
  /** what the system that made the report calls it */
  externalId: string | null;
};

export type NetSuiteExpenseLine = {
  id: string;
  line: number;
  date: TimelessDateString | null;
  categoryId: string | null;
  categoryName: string | null;
  amount: number;
  currency: string | null;
  exchangeRate: number | null;
  reportAmount: number;
  memo: string | null;
  /** the VAT the line's tax code takes out of the amount, in the line's own currency */
  taxAmount: number;
  taxCodeId: string | null;
  hasReceipt: boolean;
  isNonReimbursable: boolean;
  /** paid with a corporate card, so the company paid it and no one is reimbursed */
  isCorporateCard: boolean;
  travelRecordId: string | null;
  nonDeductibleAccountId: string | null;
};

export const SUBSIDIARIES_QUERY = `
  SELECT s.id, s.name, s.country, c.symbol AS currency, s.parent, s.iselimination
  FROM subsidiary s
  LEFT JOIN currency c ON c.id = s.currency
  ORDER BY s.id`;

export const EMPLOYEES_QUERY = `
  SELECT e.id, e.entityid, e.firstname, e.lastname, e.email, e.subsidiary, e.supervisor,
    e.isinactive
  FROM employee e
  ORDER BY e.entityid, e.id`;

export const EXPENSE_CATEGORIES_QUERY = `
  SELECT ec.id, ec.name, ec.description, ec.expenseacct, BUILTIN.DF(ec.expenseacct) AS accountname,
    ec.subsidiary, ec.isinactive
  FROM expensecategory ec
  ORDER BY ec.name, ec.id`;

export const CURRENCIES_QUERY = `SELECT c.id, c.symbol FROM currency c`;

/** An account of the chart of accounts */
export type NetSuiteAccountRecord = {
  id: string;
  number: string | null;
  name: string;
  /** NetSuite's account type, e.g. `AcctPay`, `Bank`, `CredCard`, `Expense` */
  type: string;
  /** set for an account that holds one currency only, such as a bank account */
  currency: string | null;
  subsidiaryIds: string[];
  isInactive: boolean;
};

export const ACCOUNTS_QUERY = `
  SELECT a.id, a.acctnumber, a.accountsearchdisplaynamecopy AS name, a.accttype,
    c.symbol AS currency, a.subsidiary, a.isinactive
  FROM account a
  LEFT JOIN currency c ON c.id = a.currency
  ORDER BY a.acctnumber, a.id`;

export function toAccountRecord(row: SuiteQlRow): NetSuiteAccountRecord {
  const number = text(row, 'acctnumber');
  return {
    id: requiredText(row, 'id'),
    number,
    name: text(row, 'name') ?? number ?? requiredText(row, 'id'),
    type: requiredText(row, 'accttype'),
    currency: text(row, 'currency'),
    subsidiaryIds: idList(row, 'subsidiary'),
    isInactive: flag(row, 'isinactive'),
  };
}

/** An account that a cost is charged to another company of the group on, as it is set up now */
export type NetSuiteGroupAccount = Omit<NetSuiteAccountRecord, 'currency'> & {
  /** marked in NetSuite for elimination: what companies of the group owe each other on it is taken out of their consolidated books */
  isEliminated: boolean;
};

export function groupAccountsQuery(ids: readonly string[]): string {
  return `
  SELECT a.id, a.acctnumber, a.accountsearchdisplaynamecopy AS name, a.accttype, a.subsidiary,
    a.isinactive, a.eliminate
  FROM account a
  WHERE a.id IN (${suiteQlIds(ids)})`;
}

export function toGroupAccount(row: SuiteQlRow): NetSuiteGroupAccount {
  const { currency: _, ...account } = toAccountRecord(row);
  return { ...account, isEliminated: flag(row, 'eliminate') };
}

/** The customer, or the vendor, that stands for a company of the group in the books of another one */
export type NetSuiteGroupPartner = { id: string; companyId: string; subsidiaryId: string };

export function groupPartnersQuery(kind: 'customer' | 'vendor'): string {
  return `
  SELECT partner.id, partner.representingsubsidiary AS company, books.subsidiary
  FROM ${kind} partner
  JOIN ${kind}subsidiaryrelationship books ON books.entity = partner.id
  WHERE partner.representingsubsidiary IS NOT NULL
    AND partner.isinactive = 'F'`;
}

export function toGroupPartner(row: SuiteQlRow): NetSuiteGroupPartner {
  return {
    id: requiredText(row, 'id'),
    companyId: requiredText(row, 'company'),
    subsidiaryId: requiredText(row, 'subsidiary'),
  };
}

/** SuiteQL writes a field of several records as their ids, `41, 44` */
function idList(row: SuiteQlRow, column: string): string[] {
  return text(row, column)?.split(/\s*,\s*/) ?? [];
}

/** A tax code: how much VAT a line has, and how it is reported */
export type NetSuiteTaxCode = {
  id: string;
  name: string;
  /** a fraction, e.g. 0.18 */
  rate: number | null;
  /** for what is sold, and never for what is bought */
  isForSales: boolean;
  /** the subsidiaries it is for; empty when NetSuite does not say */
  subsidiaryIds: string[];
  /** whether it is also for the subsidiaries below those */
  includesChildren: boolean;
  countryCode: string | null;
  isInactive: boolean;
};

export const TAX_CODES_QUERY = `
  SELECT s.id, s.itemid AS name, s.rate, s.available, s.subsidiary, s.includechildren,
    s.nexuscountry, s.isinactive
  FROM salestaxitem s
  ORDER BY s.itemid, s.id`;

/**
 * The tax codes that what was bought already uses, by subsidiary, with the highest rate each had. A
 * role that may not read tax codes still sees the ones on the transactions it reads.
 */
export const USED_TAX_CODES_QUERY = `
  SELECT tl.taxcode AS id, BUILTIN.DF(tl.taxcode) AS name, tl.subsidiary,
    MAX(tl.taxrate1) AS rate, 'F' AS isinactive
  FROM transactionline tl
  JOIN transaction t ON t.id = tl.transaction
  WHERE tl.taxcode IS NOT NULL
    AND t.type IN ('VendBill', 'VendCred', 'ExpRept', 'Journal')
  GROUP BY tl.taxcode, BUILTIN.DF(tl.taxcode), tl.subsidiary`;

/** `18`, `18%` and `0.18` are all the same rate; NetSuite uses each somewhere */
function taxRate(value: string | null): number | null {
  if (value === null) {
    return null;
  }
  const rate = Number(value.replace('%', ''));
  if (!Number.isFinite(rate)) {
    return null;
  }
  return value.includes('%') || Math.abs(rate) > 1 ? rate / 100 : rate;
}

export function toTaxCode(row: SuiteQlRow): NetSuiteTaxCode {
  const id = requiredText(row, 'id');
  return {
    id,
    name: text(row, 'name') ?? id,
    rate: taxRate(text(row, 'rate')),
    isForSales: text(row, 'available') === 'SALE',
    subsidiaryIds: idList(row, 'subsidiary'),
    includesChildren: flag(row, 'includechildren'),
    countryCode: text(row, 'nexuscountry'),
    isInactive: flag(row, 'isinactive'),
  };
}

/** One tax code out of its rows, one for each subsidiary that used it */
export function toUsedTaxCodes(rows: readonly SuiteQlRow[]): NetSuiteTaxCode[] {
  const byId = Map.groupBy(rows.map(toTaxCode), taxCode => taxCode.id);
  return [...byId.values()].map(own => ({
    ...own[0]!,
    rate: own.reduce<number | null>(
      (highest, { rate }) => (rate === null ? highest : Math.max(highest ?? rate, rate)),
      null,
    ),
    subsidiaryIds: own.flatMap(({ subsidiaryIds }) => subsidiaryIds),
  }));
}

/** Dates come back formatted by SQL, since SuiteQL otherwise formats them by the user's preference */
export function expenseReportsQuery(fromDate: string, toDate: string): string {
  return `
  SELECT t.id, t.tranid, TO_CHAR(t.trandate, 'YYYY-MM-DD') AS trandate, t.entity,
    BUILTIN.DF(t.entity) AS employeename, t.subsidiary, c.symbol AS currency, t.foreigntotal, t.memo,
    BUILTIN.DF(t.status) AS status, t.externalid
  FROM transaction t
  LEFT JOIN currency c ON c.id = t.currency
  WHERE t.type = 'ExpRept'
    AND t.trandate >= ${suiteQlDate(fromDate)}
    AND t.trandate <= ${suiteQlDate(toDate)}
  ORDER BY t.trandate DESC, t.id DESC`;
}

/** A Travel Record of the Israeli localization: one employee's trip */
export type NetSuiteTravelRecord = {
  id: string;
  name: string | null;
  externalId: string | null;
  employeeId: string | null;
  employeeName: string | null;
  /** the destination country's name, as NetSuite shows it */
  countryName: string | null;
  /** ISO 3166-1 alpha-3, as Accounter keeps countries */
  countryCode: string | null;
  city: string | null;
  fromDate: TimelessDateString | null;
  toDate: TimelessDateString | null;
  comments: string | null;
};

const TRAVEL_RECORD_COLUMNS = `
  SELECT r.id, r.name, r.externalid, r.custrecord_travel_employee_name AS employee,
    BUILTIN.DF(r.custrecord_travel_employee_name) AS employeename,
    r.custrecord_travel_destination_country AS country,
    BUILTIN.DF(r.custrecord_travel_destination_country) AS countryname,
    r.custrecord_travel_destination_city AS city,
    TO_CHAR(r.custrecord_travel_from_date, 'YYYY-MM-DD') AS fromdate,
    TO_CHAR(r.custrecord_travel_to_date, 'YYYY-MM-DD') AS todate,
    r.custrecord_travel_free_text AS comments
  FROM customrecord_il_travel_record r`;

export function travelRecordsQuery(ids: readonly string[]): string {
  return `${TRAVEL_RECORD_COLUMNS}
  WHERE r.id IN (${suiteQlIds(ids)})`;
}

/** The Travel Records of trips that took place, at least in part, within the range */
export function travelRecordsBetweenQuery(fromDate: string, toDate: string): string {
  return `${TRAVEL_RECORD_COLUMNS}
  WHERE r.isinactive = 'F'
    AND r.custrecord_travel_from_date <= ${suiteQlDate(toDate)}
    AND r.custrecord_travel_to_date >= ${suiteQlDate(fromDate)}
  ORDER BY r.custrecord_travel_from_date, r.id`;
}

export function toTravelRecord(row: SuiteQlRow): NetSuiteTravelRecord {
  const countryName = text(row, 'countryname');
  return {
    id: requiredText(row, 'id'),
    name: text(row, 'name'),
    externalId: text(row, 'externalid'),
    employeeId: text(row, 'employee'),
    employeeName: text(row, 'employeename'),
    countryName,
    countryCode: countryOfNetSuiteId(text(row, 'country')) ?? countryCodeFromName(countryName),
    city: text(row, 'city'),
    fromDate: optionalDate(row, 'fromdate'),
    toDate: optionalDate(row, 'todate'),
    comments: text(row, 'comments'),
  };
}

export function toSubsidiary(row: SuiteQlRow): NetSuiteSubsidiary {
  return {
    id: requiredText(row, 'id'),
    name: requiredText(row, 'name'),
    countryCode: text(row, 'country'),
    currency: text(row, 'currency'),
    parentId: text(row, 'parent'),
    isElimination: flag(row, 'iselimination'),
  };
}

export function toEmployee(row: SuiteQlRow): NetSuiteEmployee {
  const firstName = text(row, 'firstname');
  const lastName = text(row, 'lastname');
  return {
    id: requiredText(row, 'id'),
    name:
      text(row, 'entityid') ??
      ([firstName, lastName].filter(Boolean).join(' ') || requiredText(row, 'id')),
    firstName,
    lastName,
    email: text(row, 'email'),
    subsidiaryId: text(row, 'subsidiary'),
    supervisorId: text(row, 'supervisor'),
    isInactive: flag(row, 'isinactive'),
  };
}

export function toExpenseCategory(row: SuiteQlRow): NetSuiteExpenseCategory {
  return {
    id: requiredText(row, 'id'),
    name: requiredText(row, 'name'),
    description: text(row, 'description'),
    accountId: text(row, 'expenseacct'),
    accountName: text(row, 'accountname'),
    subsidiaryIds: idList(row, 'subsidiary'),
    isInactive: flag(row, 'isinactive'),
  };
}

/**
 * NetSuite keeps an expense report's total as a negative amount (it is owed to the employee); the
 * report total is shown positive, as NetSuite's own screens show it.
 */
export function toExpenseReport(row: SuiteQlRow): NetSuiteExpenseReport {
  const total = requiredNumber(row, 'foreigntotal');
  return {
    id: requiredText(row, 'id'),
    number: text(row, 'tranid'),
    date: date(row, 'trandate'),
    employeeId: requiredText(row, 'entity'),
    employeeName: text(row, 'employeename'),
    subsidiaryId: text(row, 'subsidiary'),
    currency: text(row, 'currency'),
    total: total === 0 ? 0 : -total,
    memo: text(row, 'memo'),
    status: statusName(row, 'status'),
    externalId: text(row, 'externalid'),
  };
}

/**
 * What the employee paid. NetSuite keeps a line net of the tax its tax code takes out, with the
 * whole amount beside it; a line with no tax has no other amount.
 */
function grossAmount(line: ExpenseReportLine): number {
  const net = line.foreignamount ?? line.amount;
  return line.tax1Amt ? (line.grossAmt ?? net + line.tax1Amt) : net;
}

/**
 * An expense line, with its currency as a code. A line's `currency` reference carries the
 * currency's display name, which is not always its code ("Danish Krone"), so codes are looked up
 * by id.
 */
export function toExpenseLine(
  expenseReportId: string,
  line: ExpenseReportLine,
  currencyCodes: ReadonlyMap<string, string>,
): NetSuiteExpenseLine {
  const currencyId = line.currency?.id;
  return {
    id: `${expenseReportId}:${line.line}`,
    line: line.line,
    date: line.expensedate && isStrictDate(line.expensedate) ? line.expensedate : null,
    categoryId: line.category?.id ?? null,
    categoryName: line.category?.refName ?? null,
    amount: grossAmount(line),
    currency: currencyId ? (currencyCodes.get(currencyId) ?? line.currency?.refName ?? null) : null,
    exchangeRate: line.exchangerate ?? null,
    reportAmount: line.amount,
    memo: line.memo ?? null,
    taxAmount: line.tax1Amt ?? 0,
    taxCodeId: line.taxCode?.id ?? null,
    hasReceipt: line.receipt ?? false,
    isNonReimbursable: line.isnonreimbursable ?? false,
    isCorporateCard: line.corporatecreditcard ?? false,
    travelRecordId: line.custcol_il_travel?.id ?? null,
    nonDeductibleAccountId: line.custcol_nondeductible_account?.id ?? null,
  };
}
