import { Currency, PayrollRunFileKind, WorkerEmploymentType } from '../gql/schema-types.js';
import { language, t } from '../i18n/index.js';
import { formatAmountWithCurrency } from './currency.js';
import type { TimelessDateString } from './dates.js';
import { base64ToBytes } from './files.js';
import { graphQLErrorsOf, type ResponseError } from './response-error.js';

/** A payroll month as the API names it: `YYYY-MM`. */
export type PayrollMonth = `${number}-${number}`;

const MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function isPayrollMonth(value: string | null | undefined): value is PayrollMonth {
  return !!value && MONTH_PATTERN.test(value);
}

/** `YYYY-MM` of a date (local time). */
export function toPayrollMonth(date: Date): PayrollMonth {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}` as PayrollMonth;
}

/** The month whose payroll is usually being prepared: the previous calendar month. */
export function defaultPayrollMonth(today = new Date()): PayrollMonth {
  return toPayrollMonth(new Date(today.getFullYear(), today.getMonth() - 1, 1));
}

/** The month an address names, or the one usually being prepared when it names none. */
export function payrollMonthOf(value: string | null | undefined): PayrollMonth {
  return isPayrollMonth(value) ? value : defaultPayrollMonth();
}

export function addMonths(month: PayrollMonth, count: number): PayrollMonth {
  const [year, monthIndex] = splitMonth(month);
  return toPayrollMonth(new Date(year, monthIndex - 1 + count, 1));
}

/** The first month whose days a worker's page lists: two years back. */
export function monthInputsFrom(today = new Date()): PayrollMonth {
  return addMonths(toPayrollMonth(today), -24);
}

/** Year and month number (1-12) of a `YYYY-MM` month. */
export function splitMonth(month: string): [number, number] {
  const match = MONTH_PATTERN.exec(month);
  if (!match) {
    return [Number.NaN, Number.NaN];
  }
  return [Number(match[1]), Number(match[2])];
}

const MONTH_NAMES = [
  t('January'),
  t('February'),
  t('March'),
  t('April'),
  t('May'),
  t('June'),
  t('July'),
  t('August'),
  t('September'),
  t('October'),
  t('November'),
  t('December'),
];

/** `2026-11` → `November 2026`. Anything that is not a month is shown as it is. */
export function formatMonth(month: string | null | undefined, short = false): string {
  if (!month) {
    return '';
  }
  const [year, monthNumber] = splitMonth(month);
  if (Number.isNaN(year)) {
    return month;
  }
  const name = MONTH_NAMES[monthNumber - 1];
  return `${short && language === 'en' ? name.slice(0, 3) : name} ${year}`;
}

/** The months an audit's address names (`?from=&to=`): the last twelve when it names none. */
export function auditedMonths(searchParams: URLSearchParams): {
  fromMonth: PayrollMonth;
  toMonth: PayrollMonth;
} {
  const from = searchParams.get('from');
  const to = searchParams.get('to');
  const toMonth = payrollMonthOf(to);
  return { fromMonth: isPayrollMonth(from) ? from : addMonths(toMonth, -11), toMonth };
}

/** The year an address names (`?year=`), or this one when it names none. */
export function parsePayrollYear(value: string | null, today = new Date()): number {
  const year = Number(value);
  return Number.isInteger(year) && year > 1990 && year < 2100 ? year : today.getFullYear();
}

/** The twelve months of a year, January first. */
export function monthsOfYear(year: number): PayrollMonth[] {
  return Array.from({ length: 12 }, (_, index) => toPayrollMonth(new Date(year, index, 1)));
}

/** Amounts of payroll are in shekels. */
export function formatIls(amount: number | null | undefined, digits = 2): string {
  if (amount == null || Number.isNaN(amount)) {
    return '—';
  }
  return formatAmountWithCurrency(amount, Currency.Ils, digits);
}

export function formatPercent(rate: number | null | undefined): string {
  if (rate == null) {
    return '—';
  }
  return `${Number(rate.toFixed(2))}%`;
}

export function formatNumber(value: number | null | undefined, digits = 2): string {
  if (value == null) {
    return '—';
  }
  return String(Number(value.toFixed(digits)));
}

/** Relative change from `previous` to `current`, as a fraction; null when there is no base. */
export function relativeChange(
  current: number,
  previous: number | null | undefined,
): number | null {
  if (previous == null || previous === 0) {
    return null;
  }
  return (current - previous) / Math.abs(previous);
}

/** A change worth a reviewer's look: more than this fraction either way. */
export const NOTABLE_CHANGE = 0.05;

/** What `behindPreview` compares of a month's payroll, stored (a run) or calculated (a preview). */
type MonthPayroll = {
  readonly totals: { readonly gross: number };
  readonly payslips: ReadonlyArray<{
    readonly workerId: string;
    /** the year-to-date amounts, and how many months of the tax year they count */
    readonly ytd: { readonly months: number };
  }>;
};

/**
 * How a stored run that is not final has fallen behind the month as it is calculated now. With
 * either of the two it is out of date.
 */
export function behindPreview(
  run: MonthPayroll | null | undefined,
  preview: MonthPayroll | null | undefined,
): {
  /** an input changed since (an approval, a new terms version), and the month's gross with it */
  grossDiffers: boolean;
  /**
   * an earlier month was stored since: it is in the preview's year-to-date amounts and not in the
   * run's, and the month's own gross can still be the same
   */
  leavesOutStoredMonth: boolean;
} {
  const monthsCountedNow = new Map(
    preview?.payslips.map(({ workerId, ytd }) => [workerId, ytd.months]),
  );
  return {
    grossDiffers: !!run && !!preview && Math.abs(preview.totals.gross - run.totals.gross) > 0.5,
    leavesOutStoredMonth: !!run?.payslips.some(
      ({ workerId, ytd }) => ytd.months < (monthsCountedNow.get(workerId) ?? 0),
    ),
  };
}

export const EMPLOYMENT_TYPE_LABELS: Record<WorkerEmploymentType, string> = {
  [WorkerEmploymentType.IsraeliEmployee]: t('Israeli employee'),
  [WorkerEmploymentType.ForeignEmployeeProvider]: t('Foreign (Deel / EOR)'),
  [WorkerEmploymentType.ForeignContractor]: t('Foreign contractor'),
  [WorkerEmploymentType.Consultant]: t('Consultant'),
};

export const EMPLOYMENT_TYPES: WorkerEmploymentType[] = [
  WorkerEmploymentType.IsraeliEmployee,
  WorkerEmploymentType.ForeignEmployeeProvider,
  WorkerEmploymentType.ForeignContractor,
  WorkerEmploymentType.Consultant,
];

export const RUN_FILE_LABELS: Record<PayrollRunFileKind, string> = {
  [PayrollRunFileKind.PensionUniformFile]: t('Pension uniform file (ממשק אחיד)'),
  [PayrollRunFileKind.BituachLeumiReport]: t('Bituach Leumi report'),
  [PayrollRunFileKind.Masav]: t('MASAV salary transfer'),
  [PayrollRunFileKind.Form_102]: t('Form 102'),
  [PayrollRunFileKind.Other]: t('Other'),
};

/** What the screens say for each payroll error code the server sends. */
const PAYROLL_ERROR_MESSAGES: Record<string, string> = {
  FORBIDDEN: t('You do not have access to this payroll information.'),
  NOT_FOUND: t('Not found.'),
  PAYROLL_MONTH_FINALIZED: t('The payroll of this month is finalized and can no longer change.'),
  PAYROLL_RUN_NOT_FOUND: t('There is no payroll run for this month yet.'),
  PAYROLL_RUN_INVALID_STATUS: t('The payroll run is not in a status that allows this action.'),
  PAYROLL_RUN_CHANGED: t(
    'The payroll run changed since it was loaded. Reload the month and review it again.',
  ),
  PAYROLL_EMPLOYER_SETTINGS_MISSING: t(
    'The company’s deduction file number (תיק ניכויים) is not set yet, and this form cannot be made without it. The business owner sets it on the Payroll page, under Payroll settings.',
  ),
  PAYROLL_FUND_MISSING: t('A worker of the run has deposits but no pension or training fund set.'),
  PAYROLL_COMPONENTS_MISMATCH: t('The run’s components do not add up. Recalculate the run.'),
  PAYROLL_SALARY_RECORD_EXISTS: t(
    'A worker of the run already has a salary record for this month on another charge.',
  ),
  PAYROLL_ENGINE_UNAVAILABLE: t(
    'The payroll calculation engine is not available on this server yet, so payroll cannot be calculated. Stored data is still shown.',
  ),
  PAYROLL_FORMS_UNAVAILABLE: t(
    'Payroll forms (PDF) cannot be generated on this server yet. Try again after the forms package is installed.',
  ),
  WORKER_ALREADY_LINKED: t('This worker is already linked to a login.'),
};

/**
 * Codes whose server message carries the detail the reader needs (which worker, which input,
 * which month): the screens explain the code and keep the server's words after it.
 */
const PAYROLL_ERROR_EXPLANATIONS: Record<string, string> = {
  PAYROLL_INPUT_INVALID: t(
    'A worker’s payroll inputs are invalid, so the month cannot be calculated. Fix the worker’s terms, tax profile or month inputs.',
  ),
  PAYROLL_RULES_MISSING: t(
    'The payroll rules (tax brackets, Bituach Leumi rates, minimum wage) of this month are not on the server yet, so it cannot be calculated.',
  ),
};

export type PayrollErrorInfo = { code: string | null; message: string };

/** Whether a request failed without an answer: `fetch` itself rejects with a `TypeError`. */
function isUnreachable(error: unknown): boolean {
  return (
    error instanceof TypeError || !!(error as Partial<ResponseError> | undefined)?.networkError
  );
}

/** The code and a readable message of a failed payroll request. */
export function describePayrollError(error: unknown): PayrollErrorInfo {
  const graphQLErrors = graphQLErrorsOf(error);
  for (const graphQLError of graphQLErrors) {
    const code = graphQLError.extensions?.code;
    if (typeof code !== 'string') {
      continue;
    }
    if (PAYROLL_ERROR_MESSAGES[code]) {
      return { code, message: PAYROLL_ERROR_MESSAGES[code] };
    }
    if (PAYROLL_ERROR_EXPLANATIONS[code]) {
      const detail = graphQLError.message?.trim();
      return {
        code,
        message: detail
          ? `${PAYROLL_ERROR_EXPLANATIONS[code]} ${detail}`
          : PAYROLL_ERROR_EXPLANATIONS[code],
      };
    }
  }
  const first = graphQLErrors[0];
  if (first) {
    const code = typeof first.extensions?.code === 'string' ? first.extensions.code : null;
    return { code, message: first.message };
  }
  if (isUnreachable(error)) {
    return { code: null, message: t('The server could not be reached.') };
  }
  return { code: null, message: (error as Error | undefined)?.message ?? t('Unknown error') };
}

/** Whether a request failed only because the engine or forms package is not installed yet. */
export function isUnavailableError(info: PayrollErrorInfo): boolean {
  return info.code === 'PAYROLL_ENGINE_UNAVAILABLE' || info.code === 'PAYROLL_FORMS_UNAVAILABLE';
}

/** Saves a file the server sent base64-encoded. */
export function downloadEncodedFile(file: {
  fileName: string;
  mimeType: string;
  encodedContent?: string | null;
}): boolean {
  if (!file.encodedContent) {
    return false;
  }
  const blob = new Blob([base64ToBytes(file.encodedContent)], { type: file.mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = file.fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
  return true;
}

/** Parses a number input; empty means unset. */
export function parseOptionalNumber(value: string): number | null {
  if (value.trim() === '') {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** A date input's value as the API's date type; empty means unset. */
export function toTimelessDate(value: string | null | undefined): TimelessDateString | null {
  return (value as TimelessDateString | undefined) || null;
}
