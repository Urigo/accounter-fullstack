/**
 * The check a snapshot has to pass before it can be confirmed.
 *
 * Rows are typed or read off an exported page, so they can be wrong in ways nobody notices: a
 * digit misread, a line skipped. Every page the authority prints carries its own totals, and the
 * check holds the rows against them. A snapshot that does not add up stays a draft.
 */
import {
  filingKey,
  round2,
  type BalanceLineRow,
  type EventRow,
  type FilingRow,
  type SnapshotRows,
} from './rows.helper.js';
import {
  FORMS_OF_VIEW,
  getAuthorityView,
  type AuthorityRowTarget,
  type AuthorityViewDefinition,
  type AuthorityViewKey,
} from './views.helper.js';

/** The authorities keep whole shekels, so two figures a shekel apart are the same figure. */
export const AUTHORITY_TOLERANCE = 1;

export const sameAuthorityAmount = (a: number, b: number): boolean =>
  Math.abs(round2(a - b)) <= AUTHORITY_TOLERANCE;

export type SnapshotCheckCode =
  | 'NO_ROWS'
  | 'ROWS_OF_ANOTHER_KIND'
  | 'BAD_DATE'
  | 'PRINTED_TOTAL_MISSING'
  | 'TOTAL_MISMATCH'
  | 'MISSING_VALUE'
  | 'DUPLICATE_ROW'
  | 'FORM_NOT_OF_VIEW'
  | 'MIXED_TAX_YEARS'
  | 'ROW_DOES_NOT_ADD_UP'
  | 'PERIOD_COUNT';

export interface SnapshotCheckIssue {
  code: SnapshotCheckCode;
  /** a whole English sentence, for agents and logs */
  message: string;
  /** the place of the row among the rows of its kind, from 0 */
  row: number | null;
  expected: number | null;
  actual: number | null;
}

export interface SnapshotCheck {
  passed: boolean;
  issues: SnapshotCheckIssue[];
}

type Report = (
  code: SnapshotCheckCode,
  message: string,
  details?: { row?: number; expected?: number; actual?: number },
) => void;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isRealDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const ROWS_OF_TARGET: Record<
  AuthorityRowTarget,
  keyof Omit<SnapshotRows, 'asOfDate' | 'printedTotals'>
> = {
  BALANCE_LINES: 'balanceLines',
  EVENTS: 'events',
  FILINGS: 'filings',
  NOTICES: 'notices',
  FACTS: 'facts',
};

const TARGET_NAMES: Record<AuthorityRowTarget, string> = {
  BALANCE_LINES: 'balance lines',
  EVENTS: 'movements',
  FILINGS: 'reports',
  NOTICES: 'letters',
  FACTS: 'details',
};

function checkShape(view: AuthorityViewDefinition, rows: SnapshotRows, report: Report): void {
  if (!isRealDate(rows.asOfDate)) {
    report('BAD_DATE', `The date of the snapshot, "${rows.asOfDate}", is not a date.`);
  }

  let count = 0;
  for (const target of Object.keys(ROWS_OF_TARGET) as AuthorityRowTarget[]) {
    const length = rows[ROWS_OF_TARGET[target]].length;
    if (view.targets.includes(target)) {
      count += length;
    } else if (length > 0) {
      report(
        'ROWS_OF_ANOTHER_KIND',
        `The view "${view.title}" holds no ${TARGET_NAMES[target]}, and ${length} were given.`,
      );
    }
  }
  // A list of movements or letters can be empty: nothing happened since the last export. A
  // view that shows a state always shows something.
  if (count === 0 && view.mode === 'STATE') {
    report('NO_ROWS', `The snapshot of "${view.title}" has no rows.`);
  }

  const dates: Array<[string | null, string, number]> = [
    ...rows.events.flatMap((event, row): Array<[string | null, string, number]> => [
      [event.valueDate, 'value date', row],
      [event.registrationDate, 'registration date', row],
    ]),
    ...rows.filings.flatMap((filing, row): Array<[string | null, string, number]> => [
      [filing.periodFrom, 'start of the period', row],
      [filing.periodTo, 'end of the period', row],
      [filing.transmittedAt, 'transmission date', row],
      [filing.filedAt, 'filing date', row],
    ]),
    ...rows.notices.flatMap((notice, row): Array<[string | null, string, number]> => [
      [notice.issuedAt, 'date of issue', row],
      [notice.dueAt, 'due date', row],
    ]),
    ...rows.facts.map((fact, row): [string | null, string, number] => [
      fact.validFrom,
      'valid-from date',
      row,
    ]),
  ];
  for (const [value, name, row] of dates) {
    if (value != null && !isRealDate(value)) {
      report('BAD_DATE', `Row ${row + 1}: the ${name} "${value}" is not a date.`, { row });
    }
  }

  const forms = FORMS_OF_VIEW[view.key];
  rows.filings.forEach((filing, row) => {
    if (forms && !forms.includes(filing.form as never)) {
      report(
        'FORM_NOT_OF_VIEW',
        `Row ${row + 1}: the view "${view.title}" holds no reports of the form ${filing.form}.`,
        { row },
      );
    }
  });

  rows.facts.forEach((fact, row) => {
    if (!fact.key.trim()) {
      report('MISSING_VALUE', `Row ${row + 1}: the detail has no name.`, { row });
    }
  });
  rows.notices.forEach((notice, row) => {
    if (!notice.noticeType.trim()) {
      report('MISSING_VALUE', `Row ${row + 1}: the letter has no type.`, { row });
    }
  });
}

function duplicates<T>(items: readonly T[], keyOf: (item: T) => string): number[] {
  const seen = new Set<string>();
  const rows: number[] = [];
  items.forEach((item, row) => {
    const key = keyOf(item);
    if (seen.has(key)) rows.push(row);
    seen.add(key);
  });
  return rows;
}

/** The lines of a balance view add up to the total printed on the page. */
function balanceLinesAddUp(
  rows: SnapshotRows,
  report: Report,
  options: { needsYear: boolean },
): void {
  const lines: readonly BalanceLineRow[] = rows.balanceLines;
  if (options.needsYear) {
    lines.forEach((line, row) => {
      if (line.taxYear == null) {
        report('MISSING_VALUE', `Row ${row + 1}: the line has no tax year.`, { row });
      }
    });
  }
  for (const row of duplicates(lines, line => `${line.taxYear ?? ''}|${line.topicCode ?? ''}`)) {
    report('DUPLICATE_ROW', `Row ${row + 1} repeats the year and topic of an earlier line.`, {
      row,
    });
  }

  const printed = rows.printedTotals?.balance;
  if (printed == null) {
    report(
      'PRINTED_TOTAL_MISSING',
      'The total balance printed on the page is missing, so the lines cannot be checked against it.',
    );
    return;
  }
  const sum = round2(lines.reduce((total, line) => total + line.balance, 0));
  if (!sameAuthorityAmount(sum, printed)) {
    report(
      'TOTAL_MISMATCH',
      `The lines add up to ${sum}, and the total printed on the page is ${printed}.`,
      { expected: printed, actual: sum },
    );
  }
}

/** The movements take the opening balance to the balance printed at the end of the page. */
function movementsReachBalance(
  rows: SnapshotRows,
  report: Report,
  options: { totalRequired: boolean; oneTaxYear: boolean },
): void {
  const events: readonly EventRow[] = rows.events;
  if (options.oneTaxYear) {
    const years = new Set(events.map(event => event.taxYear));
    if (years.has(null)) {
      report('MISSING_VALUE', 'A movement has no tax year.');
    } else if (years.size > 1) {
      report(
        'MIXED_TAX_YEARS',
        `The movements are of ${years.size} tax years, and this view shows one year at a time.`,
      );
    }
  }

  const printed = rows.printedTotals?.balance;
  if (printed == null) {
    if (options.totalRequired) {
      report(
        'PRINTED_TOTAL_MISSING',
        'The balance printed at the end of the movements is missing, so they cannot be checked against it.',
      );
    }
    return;
  }
  const opening = rows.printedTotals?.openingBalance ?? 0;
  const reached = round2(events.reduce((total, event) => total + event.amount, opening));
  if (!sameAuthorityAmount(reached, printed)) {
    report(
      'TOTAL_MISMATCH',
      `The movements reach a balance of ${reached}, and the balance printed on the page is ${printed}.`,
      { expected: printed, actual: reached },
    );
  }
}

function needsPeriod(filings: readonly FilingRow[], report: Report): void {
  filings.forEach((filing, row) => {
    if (!filing.periodFrom || !filing.periodTo) {
      report('MISSING_VALUE', `Row ${row + 1}: the report has no period.`, { row });
    }
  });
}

function needsTaxYear(filings: readonly FilingRow[], report: Report): void {
  filings.forEach((filing, row) => {
    if (filing.taxYear == null) {
      report('MISSING_VALUE', `Row ${row + 1}: the report has no tax year.`, { row });
    }
  });
}

function oneRowPerVersion(filings: readonly FilingRow[], report: Report): void {
  for (const row of duplicates(filings, filing => `${filingKey(filing)}|${filing.version}`)) {
    report('DUPLICATE_ROW', `Row ${row + 1} repeats the period of an earlier report.`, { row });
  }
}

/** Output tax less input tax is the amount due for the period. */
function vatReportsAddUp(rows: SnapshotRows, report: Report): void {
  needsPeriod(rows.filings, report);
  oneRowPerVersion(rows.filings, report);
  rows.filings.forEach((filing, row) => {
    const { outputTax, inputTaxEquipment = 0, inputTaxOther = 0 } = filing.figures;
    if (outputTax == null || filing.amountDue == null) {
      report(
        'MISSING_VALUE',
        `Row ${row + 1}: the report needs its output tax and its amount due.`,
        { row },
      );
      return;
    }
    const due = round2(outputTax - inputTaxEquipment - inputTaxOther);
    if (!sameAuthorityAmount(due, filing.amountDue)) {
      report(
        'ROW_DOES_NOT_ADD_UP',
        `Row ${row + 1}: output tax less input tax is ${due}, and the amount due is ${filing.amountDue}.`,
        { row, expected: filing.amountDue, actual: due },
      );
    }
  });
}

/** A period's advance is the rate times the turnover reported for it. */
function advancesAddUp(rows: SnapshotRows, report: Report): void {
  needsPeriod(rows.filings, report);
  oneRowPerVersion(rows.filings, report);
  rows.filings.forEach((filing, row) => {
    const { turnover, ratePercent } = filing.figures;
    // An advance set as a fixed amount has no rate to check it by.
    if (turnover == null || ratePercent == null || filing.amountDue == null) return;
    const due = round2((turnover * ratePercent) / 100);
    if (!sameAuthorityAmount(due, filing.amountDue)) {
      report(
        'ROW_DOES_NOT_ADD_UP',
        `Row ${row + 1}: ${ratePercent}% of a turnover of ${turnover} is ${due}, and the advance is ${filing.amountDue}.`,
        { row, expected: filing.amountDue, actual: due },
      );
    }
  });
}

/** On an assessment notice, the tax less what was paid on account is the balance. */
function assessmentAddsUp(rows: SnapshotRows, report: Report): void {
  needsTaxYear(rows.filings, report);
  oneRowPerVersion(rows.filings, report);
  rows.filings.forEach((filing, row) => {
    const {
      tax,
      balance,
      paymentsOnAccount = 0,
      withholdingCredits = 0,
      interestAndLinkage = 0,
    } = filing.figures;
    if (tax == null || balance == null) {
      report('MISSING_VALUE', `Row ${row + 1}: the assessment needs its tax and its balance.`, {
        row,
      });
      return;
    }
    const left = round2(tax + interestAndLinkage - paymentsOnAccount - withholdingCredits);
    if (!sameAuthorityAmount(left, balance)) {
      report(
        'ROW_DOES_NOT_ADD_UP',
        `Row ${row + 1}: the tax less the payments on account is ${left}, and the balance on the notice is ${balance}.`,
        { row, expected: balance, actual: left },
      );
    }
  });
}

/** A whole year of withholding reports is twelve periods, or six when reporting is bi-monthly. */
function withholdingPeriodsAreWhole(rows: SnapshotRows, report: Report): void {
  needsPeriod(rows.filings, report);
  needsTaxYear(rows.filings, report);
  const currentYear = Number(rows.asOfDate.slice(0, 4));
  const periodsOfYear = new Map<number, Set<string>>();
  for (const filing of rows.filings) {
    if (filing.taxYear == null) continue;
    const periods = periodsOfYear.get(filing.taxYear) ?? new Set<string>();
    periods.add(`${filing.periodFrom}|${filing.periodTo}`);
    periodsOfYear.set(filing.taxYear, periods);
  }
  for (const [year, periods] of periodsOfYear) {
    const whole = periods.size === 12 || periods.size === 6;
    const underWay = year >= currentYear && periods.size <= 12;
    if (!whole && !underWay) {
      report(
        'PERIOD_COUNT',
        `The year ${year} has ${periods.size} reporting periods, and a whole year has 12, or 6 when reporting is bi-monthly.`,
        { actual: periods.size },
      );
    }
  }
}

function factsAreNamedOnce(rows: SnapshotRows, report: Report): void {
  for (const row of duplicates(rows.facts, fact => `${fact.key}|${fact.validFrom ?? ''}`)) {
    report('DUPLICATE_ROW', `Row ${row + 1} repeats the detail "${rows.facts[row].key}".`, {
      row,
    });
  }
}

const VIEW_CHECKS: Record<AuthorityViewKey, (rows: SnapshotRows, report: Report) => void> = {
  VAT_BALANCE_BY_TOPIC: (rows, report) => balanceLinesAddUp(rows, report, { needsYear: false }),
  VAT_BALANCE_BY_YEAR: (rows, report) => balanceLinesAddUp(rows, report, { needsYear: true }),
  VAT_DETAILED_MOVEMENTS: (rows, report) =>
    movementsReachBalance(rows, report, { totalRequired: true, oneTaxYear: false }),
  VAT_REPORT_DATA: vatReportsAddUp,
  VAT_REPORT_COLLECTION: (rows, report) => {
    needsPeriod(rows.filings, report);
    oneRowPerVersion(rows.filings, report);
  },
  VAT_DEALER_DETAILS: factsAreNamedOnce,
  INCOME_TAX_ACCOUNT_STATUS: (rows, report) => balanceLinesAddUp(rows, report, { needsYear: true }),
  INCOME_TAX_YEAR_MOVEMENTS: (rows, report) =>
    movementsReachBalance(rows, report, { totalRequired: true, oneTaxYear: true }),
  INCOME_TAX_ADVANCES: (rows, report) => {
    advancesAddUp(rows, report);
    factsAreNamedOnce(rows, report);
  },
  INCOME_TAX_PAYMENTS: (rows, report) =>
    movementsReachBalance(rows, report, { totalRequired: false, oneTaxYear: false }),
  INCOME_TAX_ANNUAL_REPORTS: (rows, report) => {
    needsTaxYear(rows.filings, report);
    oneRowPerVersion(rows.filings, report);
  },
  INCOME_TAX_FILED_1214: (rows, report) => {
    needsTaxYear(rows.filings, report);
    oneRowPerVersion(rows.filings, report);
  },
  INCOME_TAX_ASSESSMENT_NOTICE: assessmentAddsUp,
  INCOME_TAX_FILED_6111: (rows, report) => {
    needsTaxYear(rows.filings, report);
    oneRowPerVersion(rows.filings, report);
  },
  INCOME_TAX_LETTERS: () => undefined,
  INCOME_TAX_FILE_DETAILS: factsAreNamedOnce,
  WITHHOLDING_ACCOUNT_STATUS: (rows, report) =>
    balanceLinesAddUp(rows, report, { needsYear: true }),
  WITHHOLDING_PERIOD_REPORTS: withholdingPeriodsAreWhole,
  WITHHOLDING_REPORTING_CHARACTERISTICS: factsAreNamedOnce,
  WITHHOLDING_FILE_DETAILS: factsAreNamedOnce,
  WITHHOLDING_ANNUAL_REPORTS: (rows, report) => {
    needsTaxYear(rows.filings, report);
    oneRowPerVersion(rows.filings, report);
  },
  WITHHOLDING_DIVIDENDS: (rows, report) =>
    movementsReachBalance(rows, report, { totalRequired: false, oneTaxYear: false }),
  WITHHOLDING_FOREIGN_TRANSFER_CERTIFICATES: () => undefined,
  NATIONAL_INSURANCE_ACCOUNT_STATUS: (rows, report) =>
    balanceLinesAddUp(rows, report, { needsYear: false }),
  NATIONAL_INSURANCE_PERIOD_REPORTS: (rows, report) => {
    needsPeriod(rows.filings, report);
    oneRowPerVersion(rows.filings, report);
  },
  COMPANY_REGISTRY_RECORD: factsAreNamedOnce,
};

/** Runs the check of a view over the rows of one snapshot. */
export function checkSnapshot(viewKey: string, rows: SnapshotRows): SnapshotCheck {
  const view = getAuthorityView(viewKey);
  const issues: SnapshotCheckIssue[] = [];
  const report: Report = (code, message, details = {}) => {
    issues.push({
      code,
      message,
      row: details.row ?? null,
      expected: details.expected ?? null,
      actual: details.actual ?? null,
    });
  };
  checkShape(view, rows, report);
  VIEW_CHECKS[view.key](rows, report);
  return { passed: issues.length === 0, issues };
}
