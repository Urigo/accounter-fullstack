import {
  accrueSickDays,
  addMonths,
  daysInMonth,
  monthlyLeaveAccrual,
  monthsBetween,
  SICK_DAYS_PER_MONTH,
  type YearMonth,
} from '@accounter/israeli-payroll';
import { AVERAGE_MONTHLY_WORK_HOURS } from '../../../shared/constants.js';

/**
 * One model of an employee's vacation and sick days, read by the payroll engine (the balance a
 * month starts with) and by the year-end vacation reserve.
 *
 * A balance is known from an anchor: a salary record that holds a month-end balance (the payroll
 * engine writes one), an opening balance (`employee_leave_balances`), or the start of employment
 * when the records reach back to it. From the anchor on, each month's salary record adds its
 * accrual and takes off the days taken and redeemed. The latest anchor wins; an opening balance
 * wins over a record of the same month, as a deliberate correction.
 *
 * Units: days are full working days. Accrual is the statutory yearly days scaled by the job
 * percentage (as the payroll engine accrues), so a job percentage below 100 is read as fewer full
 * days a week, and the days taken are full days. The job percentage cannot tell fewer days from
 * shorter days; a part-timer who works every day for fewer hours is outside this convention.
 *
 * Simplifications, as in the payroll engine: seniority runs continuously from the start date, and a
 * month with a salary record accrues in full, apart from the start month, which accrues its
 * employed part (see statutoryVacationAccrual). A month with no salary record accrues nothing and is
 * reported as a gap (unpaid leave accrues nothing; maternity leave and some reserve-duty months
 * have no record but do accrue, so a gap needs a look).
 */

type Numeric = string | number | null | undefined;

/** The `salaries` columns the walk reads. */
export interface LeaveSalaryRow {
  month: string;
  job_percentage?: Numeric;
  hours?: Numeric;
  vacation_takeout?: Numeric;
  vacation_days_taken?: Numeric;
  vacation_days_accrued?: Numeric;
  vacation_days_redeemed?: Numeric;
  vacation_days_balance?: Numeric;
  sickness_days_taken?: Numeric;
  sickness_days_accrued?: Numeric;
  sickness_days_balance?: Numeric;
}

/** An `employee_leave_balances` row: the balances at the end of `as_of_month`. */
export interface LeaveOpeningBalance {
  as_of_month: string;
  vacation_days: Numeric;
  sickness_days: Numeric;
}

export type LeaveKind = 'VACATION' | 'SICK';

export type LeaveAnchor =
  | { kind: 'RECORD'; month: string; days: number }
  | { kind: 'OPENING'; month: string; days: number }
  | { kind: 'START'; month: string; days: 0 };

export type LeaveProblem =
  /** The records do not reach back to the start of employment, and no balance is known. */
  | { kind: 'UNKNOWN_OPENING'; startMonth: string; firstRecordMonth: string | null }
  /** Months after the anchor whose days taken are not recorded. */
  | { kind: 'UNKNOWN_TAKEN'; months: string[] };

export type LeaveWarning =
  /** Months after the anchor with no salary record: nothing accrued in them. */
  | { kind: 'GAP_MONTHS'; months: string[] }
  /** A recorded balance that differs from the one walked from the anchor before it. */
  | { kind: 'BALANCE_MISMATCH'; month: string; recorded: number; computed: number }
  /** Months that paid out vacation (`vacation_takeout`) without saying how many days. */
  | { kind: 'REDEMPTION_WITHOUT_DAYS'; months: string[] };

export interface LeaveWalkResult {
  /** The balance at the end of `throughMonth`; null when it cannot be known (see `problems`). */
  balance: number | null;
  anchor: LeaveAnchor | null;
  /** Salary records walked after the anchor. */
  monthsWalked: number;
  accrued: number;
  taken: number;
  redeemed: number;
  problems: LeaveProblem[];
  warnings: LeaveWarning[];
}

export interface LeaveWalkInput {
  /** The employee's start date, YYYY-MM-DD (or YYYY-MM). */
  startDate: string;
  /** The last month to include, YYYY-MM: the balance is the one at its end. */
  throughMonth: string;
  rows: readonly LeaveSalaryRow[];
  openings?: readonly LeaveOpeningBalance[];
  /** Work days a week in a month (the employee's terms); 5 when not given. */
  workDaysPerWeekOf?: (month: string) => number;
}

const num = (value: Numeric): number | null => {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const round4 = (value: number) => Math.round(value * 10_000) / 10_000;

/**
 * The share of a full-time job a salary record stands for: the job percentage, or for an hourly
 * record (job percentage 0) the hours over a full-time month. Capped at 1.
 */
export function rowJobShare(row: Pick<LeaveSalaryRow, 'job_percentage' | 'hours'>): number {
  const percentage = num(row.job_percentage);
  if (percentage && percentage > 0) {
    return Math.min(1, percentage / 100);
  }
  const hours = num(row.hours);
  if (hours && hours > 0) {
    return Math.min(1, hours / AVERAGE_MONTHLY_WORK_HOURS);
  }
  return 0;
}

/** The seniority year a month falls in: 1 in the first 12 months from the start month. */
export function seniorityYear(startDate: string, month: string): number {
  return (
    Math.floor(
      Math.max(0, monthsBetween(startDate.slice(0, 7) as YearMonth, month as YearMonth)) / 12,
    ) + 1
  );
}

/**
 * The part of the start month an employee was employed in: the calendar days from the start date
 * to the month end over the days in the month. 1 for any other month.
 */
export function startMonthShare(startDate: string, month: string): number {
  if (startDate.slice(0, 7) !== month) {
    return 1;
  }
  const days = daysInMonth(month as YearMonth);
  const startDay = Number(startDate.slice(8, 10)) || 1;
  return Math.max(0, days - startDay + 1) / days;
}

const roundHalfDay = (value: number) => Math.round(value * 2) / 2;

/**
 * The statutory vacation days a month earns (Annual Leave Law), by seniority and job share. In the
 * start month a monthly employee earns only the part of the month they were employed in, rounded
 * to the half day as payslips keep vacation balances. An hourly month is not prorated: its hours
 * already count only the days worked.
 */
export function statutoryVacationAccrual(params: {
  startDate: string;
  month: string;
  workDaysPerWeek: number;
  jobShare: number;
  /** the job share comes from the hours worked (an hourly month), not a job percentage */
  hourly?: boolean;
}): number {
  if (params.jobShare <= 0) {
    return 0;
  }
  const accrual = monthlyLeaveAccrual({
    seniorityYear: seniorityYear(params.startDate, params.month),
    workDaysPerWeek: params.workDaysPerWeek >= 6 ? 6 : 5,
    jobPercentage: params.jobShare * 100,
    year: Number(params.month.slice(0, 4)),
  });
  const share = params.hourly ? 1 : startMonthShare(params.startDate, params.month);
  return share < 1 ? roundHalfDay(accrual * share) : accrual;
}

/**
 * The work days a week of a month, from an employee's effective-dated terms (`employee_terms`): the
 * version with the latest `effective_from` not after the month. 5 when no version applies.
 */
export function workDaysPerWeekFromTerms(
  terms: readonly { effective_from: string; work_days_per_week: number | string }[],
): (month: string) => number {
  return month => {
    let current: (typeof terms)[number] | null = null;
    for (const version of terms) {
      if (
        version.effective_from <= month &&
        (!current || version.effective_from > current.effective_from)
      ) {
        current = version;
      }
    }
    return current ? Number(current.work_days_per_week) : 5;
  };
}

interface KindColumns {
  taken: (row: LeaveSalaryRow) => number | null;
  balance: (row: LeaveSalaryRow) => number | null;
  opening: (opening: LeaveOpeningBalance) => number | null;
  /** The balance after the month, from the one before it; also returns what the month accrued. */
  step: (
    running: number,
    row: LeaveSalaryRow,
    taken: number,
    redeemed: number,
    input: LeaveWalkInput,
  ) => { next: number; accrued: number };
}

const COLUMNS: Record<LeaveKind, KindColumns> = {
  VACATION: {
    taken: row => num(row.vacation_days_taken),
    balance: row => num(row.vacation_days_balance),
    opening: opening => num(opening.vacation_days),
    step: (running, row, taken, redeemed, input) => {
      const accrued =
        num(row.vacation_days_accrued) ??
        statutoryVacationAccrual({
          startDate: input.startDate,
          month: row.month,
          workDaysPerWeek: input.workDaysPerWeekOf?.(row.month) ?? 5,
          jobShare: rowJobShare(row),
          hourly: (num(row.job_percentage) ?? 0) <= 0,
        });
      return { next: round4(running + accrued - taken - redeemed), accrued };
    },
  },
  SICK: {
    taken: row => num(row.sickness_days_taken),
    balance: row => num(row.sickness_days_balance),
    opening: opening => num(opening.sickness_days),
    step: (running, row, taken) => {
      const recorded = num(row.sickness_days_accrued);
      const accrued = recorded ?? round4(SICK_DAYS_PER_MONTH * rowJobShare(row));
      // the law caps the balance at accrual (90 days), as the payroll engine does
      const next = accrueSickDays({
        balance: running,
        monthsWorked: accrued / SICK_DAYS_PER_MONTH,
        used: taken,
      });
      return { next, accrued };
    },
  },
};

/**
 * Walks an employee's salary records and opening balances to the balance of one kind of leave at
 * the end of `throughMonth`. Records before the start month are ignored. Never throws: what cannot
 * be known is returned in `problems`, what needs a look in `warnings`.
 */
export function walkLeaveBalance(kind: LeaveKind, input: LeaveWalkInput): LeaveWalkResult {
  const columns = COLUMNS[kind];
  const startMonth = input.startDate.slice(0, 7);
  const through = input.throughMonth;

  const rows = [...input.rows]
    .filter(row => row.month >= startMonth && row.month <= through)
    .sort((a, b) => a.month.localeCompare(b.month));
  const openings = new Map<string, number>();
  for (const opening of input.openings ?? []) {
    const days = columns.opening(opening);
    if (days !== null && opening.as_of_month <= through) {
      openings.set(opening.as_of_month, days);
    }
  }

  const result: LeaveWalkResult = {
    balance: null,
    anchor: null,
    monthsWalked: 0,
    accrued: 0,
    taken: 0,
    redeemed: 0,
    problems: [],
    warnings: [],
  };
  if (through < startMonth) {
    // not employed yet
    return { ...result, balance: 0 };
  }

  const firstRecordMonth = rows[0]?.month ?? null;
  // A hire late in a month is often paid with the next month's salary.
  const reachesStart =
    firstRecordMonth !== null && firstRecordMonth <= addMonths(startMonth as YearMonth, 1);
  const hiredThisMonth = rows.length === 0 && startMonth === through;

  let running: number | null = null;
  let unknownTaken: string[] = [];
  let redemptionWithoutDays: string[] = [];
  let walkedMonths: string[] = [];
  const mismatches: LeaveWarning[] = [];

  const resetAfterAnchor = (anchor: LeaveAnchor) => {
    result.anchor = anchor;
    result.monthsWalked = 0;
    result.accrued = 0;
    result.taken = 0;
    result.redeemed = 0;
    unknownTaken = [];
    redemptionWithoutDays = [];
    walkedMonths = [];
  };

  if (reachesStart || hiredThisMonth) {
    running = 0;
    resetAfterAnchor({ kind: 'START', month: startMonth, days: 0 });
  }

  // Openings before the first record still anchor: walk every month that has either.
  const months = [...new Set([...rows.map(row => row.month), ...openings.keys()])].sort();
  const rowByMonth = new Map(rows.map(row => [row.month, row]));
  for (const month of months) {
    const row = rowByMonth.get(month);
    if (row) {
      const recorded = columns.balance(row);
      const taken = columns.taken(row);
      const redeemedDays = kind === 'VACATION' ? num(row.vacation_days_redeemed) : 0;
      if (kind === 'VACATION' && redeemedDays === null && (num(row.vacation_takeout) ?? 0) > 0) {
        redemptionWithoutDays.push(month);
      }
      const redeemed = redeemedDays ?? 0;

      let computed: number | null = null;
      if (running !== null && taken !== null) {
        const { next, accrued } = columns.step(running, row, taken, redeemed, input);
        computed = next;
        result.accrued = round4(result.accrued + accrued);
        result.taken = round4(result.taken + taken);
        result.redeemed = round4(result.redeemed + redeemed);
      }

      if (recorded === null) {
        if (taken === null) {
          unknownTaken.push(month);
        }
        running = computed;
        result.monthsWalked += 1;
        walkedMonths.push(month);
      } else {
        if (computed !== null && Math.abs(computed - recorded) > 0.01) {
          mismatches.push({ kind: 'BALANCE_MISMATCH', month, recorded, computed });
        }
        running = recorded;
        resetAfterAnchor({ kind: 'RECORD', month, days: recorded });
      }
    }

    const opening = openings.get(month);
    if (opening !== undefined) {
      running = opening;
      resetAfterAnchor({ kind: 'OPENING', month, days: opening });
    }
  }

  if (!result.anchor) {
    result.problems.push({ kind: 'UNKNOWN_OPENING', startMonth, firstRecordMonth });
  }
  if (unknownTaken.length) {
    result.problems.push({ kind: 'UNKNOWN_TAKEN', months: unknownTaken });
  }

  // gaps after the anchor (from the first walked month when the anchor is the start of work)
  if (result.anchor) {
    const from =
      result.anchor.kind === 'START'
        ? (walkedMonths[0] ?? through)
        : addMonths(result.anchor.month as YearMonth, 1);
    const recordMonths = new Set(rows.map(row => row.month));
    const gaps: string[] = [];
    for (let month = from; month <= through; month = addMonths(month as YearMonth, 1)) {
      if (!recordMonths.has(month)) {
        gaps.push(month);
      }
    }
    if (gaps.length) {
      result.warnings.push({ kind: 'GAP_MONTHS', months: gaps });
    }
  }
  result.warnings.push(...mismatches);
  if (redemptionWithoutDays.length) {
    result.warnings.push({ kind: 'REDEMPTION_WITHOUT_DAYS', months: redemptionWithoutDays });
  }

  result.balance = result.problems.length ? null : running;
  return result;
}

/** Human-readable text of a problem or warning, naming no one. */
export function describeLeaveIssue(issue: LeaveProblem | LeaveWarning): string {
  switch (issue.kind) {
    case 'UNKNOWN_OPENING':
      return issue.firstRecordMonth
        ? `salary records start in ${issue.firstRecordMonth}, after the start of work (${issue.startMonth}), and no balance is known: enter an opening balance`
        : `no salary records since the start of work (${issue.startMonth}) and no balance is known: enter an opening balance`;
    case 'UNKNOWN_TAKEN':
      return `days taken are not recorded for ${formatMonths(issue.months)}: record them on the salary records, or enter an opening balance as of ${issue.months[issue.months.length - 1]} or later`;
    case 'GAP_MONTHS':
      return `no salary record for ${formatMonths(issue.months)}: nothing accrued in those months`;
    case 'BALANCE_MISMATCH':
      return `the balance recorded for ${issue.month} (${issue.recorded}) differs from the one computed from earlier months (${issue.computed})`;
    case 'REDEMPTION_WITHOUT_DAYS':
      return `vacation was paid out in ${formatMonths(issue.months)} without the number of days redeemed`;
  }
}

function formatMonths(months: readonly string[]): string {
  if (months.length <= 4) {
    return months.join(', ');
  }
  return `${months.slice(0, 3).join(', ')} and ${months.length - 3} more months`;
}
