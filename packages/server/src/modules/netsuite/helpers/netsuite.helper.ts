import type { TimelessDateString } from '../../../shared/types/index.js';
import type { ExpenseReportLine, SuiteQlRow } from '../../app-providers/netsuite/schemas.js';

export type NetSuiteSubsidiary = {
  id: string;
  name: string;
  countryCode: string | null;
  currency: string | null;
  isElimination: boolean;
};

export type NetSuiteEmployee = {
  id: string;
  name: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  subsidiaryId: string | null;
  isInactive: boolean;
};

export type NetSuiteExpenseCategory = {
  id: string;
  name: string;
  description: string | null;
  accountId: string | null;
  accountName: string | null;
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
  hasReceipt: boolean;
  isNonReimbursable: boolean;
  /** paid with a corporate card, so the company paid it and no one is reimbursed */
  isCorporateCard: boolean;
  travelRecordId: string | null;
  nonDeductibleAccountId: string | null;
};

/**
 * A strict `YYYY-MM-DD`. Stricter than the shared `isTimelessDateString` (which accepts `2026-1-1`
 * and a few other spellings), since dates are written into SuiteQL text.
 */
function isStrictDate(value: string): value is TimelessDateString {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}

/**
 * SuiteQL has no bound parameters over REST, so every value put into a query is checked first.
 * Dates must be `YYYY-MM-DD`.
 */
function suiteQlDate(value: string): string {
  if (!isStrictDate(value)) {
    throw new Error(`Not a date: ${value}`);
  }
  return `TO_DATE('${value}', 'YYYY-MM-DD')`;
}

export const SUBSIDIARIES_QUERY = `
  SELECT s.id, s.name, s.country, c.symbol AS currency, s.iselimination
  FROM subsidiary s
  LEFT JOIN currency c ON c.id = s.currency
  ORDER BY s.id`;

export const EMPLOYEES_QUERY = `
  SELECT e.id, e.entityid, e.firstname, e.lastname, e.email, e.subsidiary, e.isinactive
  FROM employee e
  ORDER BY e.entityid, e.id`;

export const EXPENSE_CATEGORIES_QUERY = `
  SELECT ec.id, ec.name, ec.description, ec.expenseacct, BUILTIN.DF(ec.expenseacct) AS accountname,
    ec.isinactive
  FROM expensecategory ec
  ORDER BY ec.name, ec.id`;

export const CURRENCIES_QUERY = `SELECT c.id, c.symbol FROM currency c`;

/** Dates come back formatted by SQL, since SuiteQL otherwise formats them by the user's preference */
export function expenseReportsQuery(fromDate: string, toDate: string): string {
  return `
  SELECT t.id, t.tranid, TO_CHAR(t.trandate, 'YYYY-MM-DD') AS trandate, t.entity,
    BUILTIN.DF(t.entity) AS employeename, t.subsidiary, c.symbol AS currency, t.foreigntotal, t.memo,
    BUILTIN.DF(t.status) AS status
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
  employeeId: string | null;
  /** the destination country's name, as NetSuite shows it */
  countryName: string | null;
  city: string | null;
  fromDate: TimelessDateString | null;
  toDate: TimelessDateString | null;
  comments: string | null;
};

/** Ids go into SuiteQL text, so only plain NetSuite internal ids (digits) are accepted */
function suiteQlIds(ids: readonly string[]): string {
  for (const id of ids) {
    if (!/^\d+$/.test(id)) {
      throw new Error(`Not a NetSuite internal id: ${id}`);
    }
  }
  return ids.join(', ');
}

export function travelRecordsQuery(ids: readonly string[]): string {
  return `
  SELECT r.id, r.custrecord_travel_employee_name AS employee,
    BUILTIN.DF(r.custrecord_travel_destination_country) AS countryname,
    r.custrecord_travel_destination_city AS city,
    TO_CHAR(r.custrecord_travel_from_date, 'YYYY-MM-DD') AS fromdate,
    TO_CHAR(r.custrecord_travel_to_date, 'YYYY-MM-DD') AS todate,
    r.custrecord_travel_free_text AS comments
  FROM customrecord_il_travel_record r
  WHERE r.id IN (${suiteQlIds(ids)})`;
}

/** A SuiteQL value as a string, or null where SuiteQL left the column out */
function text(row: SuiteQlRow, column: string): string | null {
  const value = row[column];
  return value === undefined || value === null || value === '' ? null : String(value);
}

function requiredText(row: SuiteQlRow, column: string): string {
  const value = text(row, column);
  if (value === null) {
    throw new Error(`NetSuite row is missing "${column}"`);
  }
  return value;
}

/** SuiteQL writes booleans as `T` / `F` */
function date(row: SuiteQlRow, column: string): TimelessDateString {
  const value = requiredText(row, column);
  if (!isStrictDate(value)) {
    throw new Error(`NetSuite row has "${column}" that is not a YYYY-MM-DD date: ${value}`);
  }
  return value;
}

function flag(row: SuiteQlRow, column: string): boolean {
  return text(row, column) === 'T';
}

function optionalDate(row: SuiteQlRow, column: string): TimelessDateString | null {
  const value = text(row, column);
  return value !== null && isStrictDate(value) ? value : null;
}

export function toTravelRecord(row: SuiteQlRow): NetSuiteTravelRecord {
  return {
    id: requiredText(row, 'id'),
    employeeId: text(row, 'employee'),
    countryName: text(row, 'countryname'),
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
    isInactive: flag(row, 'isinactive'),
  };
}

/**
 * NetSuite keeps an expense report's total as a negative amount (it is owed to the employee); the
 * report total is shown positive, as NetSuite's own screens show it.
 */
export function toExpenseReport(row: SuiteQlRow): NetSuiteExpenseReport {
  const total = Number(requiredText(row, 'foreigntotal'));
  if (!Number.isFinite(total)) {
    throw new Error(`NetSuite expense report ${text(row, 'id')} has a non-numeric total`);
  }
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
    // BUILTIN.DF names a status with its record type: `Expense Report : Approved by Accounting`
    status: text(row, 'status')?.split(' : ').at(-1) ?? null,
  };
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
    amount: line.foreignamount ?? line.amount,
    currency: currencyId ? (currencyCodes.get(currencyId) ?? line.currency?.refName ?? null) : null,
    exchangeRate: line.exchangerate ?? null,
    reportAmount: line.amount,
    memo: line.memo ?? null,
    hasReceipt: line.receipt ?? false,
    isNonReimbursable: line.isnonreimbursable ?? false,
    isCorporateCard: line.corporatecreditcard ?? false,
    travelRecordId: line.custcol_il_travel?.id ?? null,
    nonDeductibleAccountId: line.custcol_nondeductible_account?.id ?? null,
  };
}
