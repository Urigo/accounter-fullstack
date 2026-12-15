import { CountryCode, Currency } from '../../../shared/enums.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type {
  NetSuiteExpenseLine,
  NetSuiteExpenseReport,
  NetSuiteTravelRecord,
} from './netsuite.helper.js';

/** A business trip expense category, as the business trips module stores it */
export type TripExpenseCategory =
  'FLIGHT' | 'ACCOMMODATION' | 'TRAVEL_AND_SUBSISTENCE' | 'CAR_RENTAL' | 'OTHER';

/**
 * Expense report statuses whose lines are synced. Earlier ones (in progress, pending approval) may
 * still change, and rejected or voided reports are not expenses at all.
 */
const SYNCED_STATUSES = new Set([
  'Approved by Accounting',
  'Approved (Overridden) by Accounting',
  'Paid In Full',
]);

export function isSyncedStatus(status: string | null): boolean {
  return status !== null && SYNCED_STATUSES.has(status);
}

/**
 * Words in a NetSuite expense category name that make it a business trip category, in order: the
 * first rule that matches wins. NetSuite users name categories freely, so this is a first guess;
 * the result is stored per category (`netsuite_links`), so it can be corrected there.
 */
const CATEGORY_RULES: ReadonlyArray<readonly [RegExp, TripExpenseCategory]> = [
  [/flight|airfare|air ticket|airline|טיס/i, 'FLIGHT'],
  [/hotel|lodging|accommodation|לינה|מלון/i, 'ACCOMMODATION'],
  [/car rental|rent a car|rental car|fuel|השכרת רכב|דלק/i, 'CAR_RENTAL'],
  [/meal|per diem|perdiem|subsistence|taxi|transport|ארוח|אש"ל|מונית/i, 'TRAVEL_AND_SUBSISTENCE'],
  [/travel|trip|נסיע/i, 'OTHER'],
];

/** The trip category for a NetSuite expense category, or null when it is not a travel expense */
export function tripCategoryForExpenseCategory(name: string | null): TripExpenseCategory | null {
  if (!name) {
    return null;
  }
  return CATEGORY_RULES.find(([pattern]) => pattern.test(name))?.[1] ?? null;
}

const ACCOUNTER_CURRENCIES = new Set<string>(Object.values(Currency));

export function isAccounterCurrency(code: string | null): code is Currency {
  return code !== null && ACCOUNTER_CURRENCIES.has(code);
}

const COUNTRY_CODES_BY_NAME = new Map(
  Object.entries(CountryCode).map(([name, code]) => [name.toLowerCase(), code]),
);

/** A country's 3-letter code from its name as NetSuite shows it; null when no name matches */
export function countryCodeByName(name: string | null): CountryCode | null {
  return name ? (COUNTRY_CODES_BY_NAME.get(name.trim().toLowerCase()) ?? null) : null;
}

/** The NetSuite record a line's trip is created from */
export type TripSource =
  | { recordType: 'travel_record'; netsuiteId: string }
  | { recordType: 'expense_report'; netsuiteId: string };

export type PlannedLine = {
  line: NetSuiteExpenseLine;
  category: TripExpenseCategory;
  date: TimelessDateString;
  currency: Currency;
  trip: TripSource;
};

export type SkippedLine = { line: NetSuiteExpenseLine; reason: string };

export type ExpenseReportPlan = { lines: PlannedLine[]; skipped: SkippedLine[] };

/**
 * Which lines of an expense report become trip expenses, and on which trip. Pure: what already
 * exists in Accounter is passed in.
 *
 * - A line with a Travel Record goes to that record's trip; any other travel line goes to a trip
 *   made for its expense report.
 * - A line counts as travel when it has a Travel Record or its category maps to a trip category
 *   (`categoryFor`); a Travel Record line whose category does not map becomes OTHER.
 * - Corporate card lines are left out for now: the company paid them, so they belong in Accounter
 *   as card transactions, not as employee-paid expenses.
 */
export function planExpenseReport(args: {
  report: NetSuiteExpenseReport;
  lines: readonly NetSuiteExpenseLine[];
  syncedLineIds: ReadonlySet<string>;
  categoryFor: (line: NetSuiteExpenseLine) => TripExpenseCategory | null;
}): ExpenseReportPlan {
  const { report, lines, syncedLineIds, categoryFor } = args;
  const plan: ExpenseReportPlan = { lines: [], skipped: [] };

  for (const line of lines) {
    const skip = (reason: string) => plan.skipped.push({ line, reason });

    if (syncedLineIds.has(line.id)) {
      continue;
    }
    if (!isSyncedStatus(report.status)) {
      skip(`the expense report is ${report.status ?? 'without a status'}, not approved`);
      continue;
    }
    const category = categoryFor(line) ?? (line.travelRecordId ? 'OTHER' : null);
    if (!category) {
      skip(`"${line.categoryName ?? 'no category'}" is not a travel expense category`);
      continue;
    }
    if (line.isCorporateCard) {
      skip('paid with a corporate card; card lines are not synced yet');
      continue;
    }
    if (!line.date) {
      skip('the line has no expense date');
      continue;
    }
    if (!isAccounterCurrency(line.currency)) {
      skip(`currency ${line.currency ?? 'missing'} is not supported`);
      continue;
    }
    if (!Number.isFinite(line.amount) || line.amount <= 0) {
      skip('the line has no positive amount');
      continue;
    }
    plan.lines.push({
      line,
      category,
      date: line.date,
      currency: line.currency,
      trip: line.travelRecordId
        ? { recordType: 'travel_record', netsuiteId: line.travelRecordId }
        : { recordType: 'expense_report', netsuiteId: report.id },
    });
  }
  return plan;
}

export type TripDetails = {
  name: string;
  destinationCode: CountryCode | null;
  purpose: string | null;
  arrival: TimelessDateString;
  departure: TimelessDateString;
};

function earliest(dates: readonly TimelessDateString[]): TimelessDateString {
  return dates.reduce((a, b) => (b < a ? b : a));
}

function latest(dates: readonly TimelessDateString[]): TimelessDateString {
  return dates.reduce((a, b) => (b > a ? b : a));
}

/**
 * Name, destination and the attendee's dates for a trip made from NetSuite. Names carry the
 * NetSuite record so that they stay unique (trip names must be). The dates come from the Travel
 * Record when it has them, otherwise from the expense dates of the trip's lines.
 */
export function tripDetails(args: {
  source: TripSource;
  report: NetSuiteExpenseReport;
  travelRecord: NetSuiteTravelRecord | null;
  lineDates: readonly TimelessDateString[];
}): TripDetails {
  const { source, report, travelRecord, lineDates } = args;
  const employee = report.employeeName ?? `employee ${report.employeeId}`;
  if (source.recordType === 'travel_record') {
    const place = [travelRecord?.city, travelRecord?.countryName].filter(Boolean).join(', ');
    return {
      name: `NetSuite travel ${source.netsuiteId}: ${employee}${place ? `, ${place}` : ''}`,
      destinationCode: countryCodeByName(travelRecord?.countryName ?? null),
      purpose: travelRecord?.comments ?? null,
      arrival: travelRecord?.fromDate ?? earliest(lineDates),
      departure: travelRecord?.toDate ?? latest(lineDates),
    };
  }
  return {
    name: `NetSuite expense report ${report.number ?? report.id}: ${employee}`,
    destinationCode: null,
    purpose: report.memo,
    arrival: earliest(lineDates),
    departure: latest(lineDates),
  };
}

/** The serial number of the invoice generated for a line: the report's number and the line */
export function generatedInvoiceSerial(
  report: NetSuiteExpenseReport,
  line: NetSuiteExpenseLine,
): string {
  return `NS-${report.number ?? report.id}-${line.line}`;
}

export function expenseDescription(line: NetSuiteExpenseLine): string {
  return [line.categoryName, line.memo].filter(Boolean).join(': ') || 'NetSuite expense';
}
