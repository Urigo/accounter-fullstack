/**
 * Employer cost and weighted headcount of salary records.
 *
 * Pure helpers over `accounter_schema.salaries` rows, shared by the salary ledger generation and
 * by the form 973 report (Part B headcount, Part E employees and employer-cost salaries).
 *
 * A row of `salaries` is one employee-month: its primary key is `(month, employee_id)` and
 * `month` is a `yyyy-MM` string (see `normalizeSalaryMonth`).
 */

type NumericField = string | number | null | undefined;

/** The amount columns of a salary record that make up the employer cost. */
export interface EmployerCostRecord {
  base_salary?: NumericField;
  global_additional_hours?: NumericField;
  bonus?: NumericField;
  gift?: NumericField;
  recovery?: NumericField;
  vacation_takeout?: NumericField;
  reserve_duty_pay?: NumericField;
  travel_and_subsistence?: NumericField;
  social_security_amount_employer?: NumericField;
  pension_employer_amount?: NumericField;
  compensations_employer_amount?: NumericField;
  training_fund_employer_amount?: NumericField;
}

/** The columns of a salary record that headcount needs. */
export interface HeadcountRecord {
  month: string;
  /**
   * Percentage of a full-time position. The column is `numeric(5,2) NOT NULL DEFAULT 100`, so a
   * row from the database always has one.
   */
  job_percentage?: NumericField;
  /**
   * The base salary of the month. A record without one (null or 0) is a settlement-only payslip,
   * for example a vacation takeout or recovery paid after the employee left, and is not an
   * employed month.
   */
  base_salary?: NumericField;
}

/** The parts of an employer's cost of one employee-month, as the salary ledger books them. */
export interface EmployerCostBreakdown {
  /**
   * Gross salary: base salary, global additional hours, bonus, gift, recovery, vacation takeout,
   * reserve duty pay and travel and subsistence.
   */
  salaryExpense: number;
  /** Employer share of national insurance (ביטוח לאומי, חלק המעסיק). */
  socialSecurityEmployer: number;
  /** Employer share of the pension fund. */
  pensionEmployer: number;
  /** Employer contribution to severance (compensations, פיצויים). */
  compensationsEmployer: number;
  /** Employer share of the training fund (קרן השתלמות). */
  trainingFundEmployer: number;
}

/** Reads a nullable `numeric` column (a string from pg) as a number, missing as zero. */
function amount(value: NumericField): number {
  return Number(value ?? '0');
}

/**
 * The employer cost of one salary record, split by component.
 *
 * This is the logic the salary ledger used inline to build its monthly expense entries, moved
 * here unchanged so the ledger and form 973 cannot disagree on what an employer pays. The
 * components are the ones the ledger debits to expense tax categories. Employee-side deductions
 * (income tax, employee national insurance, health, employee pension and training fund) are
 * not an extra cost: they are withheld from the gross salary, which is already counted. Zkufot
 * (employee benefits that the ledger books to both an expense and an income category) are not
 * part of the cost.
 *
 * Payroll's counterpart is `employerCost` in `israeli-payroll/src/payslip.ts`. The two agree
 * except for expense reimbursements: payroll counts them in the employer cost, but a salary row
 * has no column for them, so they are not here. `employer-cost-payroll-parity.test.ts` keeps the
 * two definitions tied together.
 */
export function employerCostBreakdownOfSalaryRecord(
  row: EmployerCostRecord,
): EmployerCostBreakdown {
  const salaryExpense =
    amount(row.base_salary) +
    amount(row.global_additional_hours) +
    amount(row.bonus) +
    amount(row.gift) +
    amount(row.recovery) +
    amount(row.vacation_takeout) +
    amount(row.reserve_duty_pay) +
    amount(row.travel_and_subsistence);

  return {
    salaryExpense,
    socialSecurityEmployer: amount(row.social_security_amount_employer),
    pensionEmployer: amount(row.pension_employer_amount),
    compensationsEmployer: amount(row.compensations_employer_amount),
    trainingFundEmployer: amount(row.training_fund_employer_amount),
  };
}

/**
 * The total employer cost of one salary record: the gross salary plus every employer-side
 * contribution (national insurance, pension, compensations, training fund).
 *
 * The result is not rounded.
 */
export function employerCostOfSalaryRecord(row: EmployerCostRecord): number {
  const breakdown = employerCostBreakdownOfSalaryRecord(row);
  return (
    breakdown.salaryExpense +
    breakdown.socialSecurityEmployer +
    breakdown.pensionEmployer +
    breakdown.compensationsEmployer +
    breakdown.trainingFundEmployer
  );
}

/**
 * The calendar year of a salary `month`, or `undefined` when it does not start with `yyyy-mm`.
 *
 * `month` is read as text, never through `new Date()`: a date-only string is parsed as UTC
 * midnight, which is the previous month (or year) west of UTC. A `yyyy-mm-dd` value is read by
 * its prefix, like `normalizeSalaryMonth` does.
 */
export function salaryMonthYear(month: string): number | undefined {
  const match = /^(\d{4})-\d{2}(?:-|$)/.exec(month);
  return match ? Number(match[1]) : undefined;
}

/**
 * Groups salary records by the calendar year of their `month`, for multi-year use (the form 973
 * baseline of two years, and Part B over years Y-4..Y). Years come out in ascending order and
 * records keep their input order. Records whose month cannot be read are left out.
 */
export function byYear<T extends { month: string }>(rows: readonly T[]): Map<number, T[]> {
  const grouped = new Map<number, T[]>();
  for (const row of rows) {
    const year = salaryMonthYear(row.month);
    if (year === undefined) {
      continue;
    }
    const yearRows = grouped.get(year);
    if (yearRows) {
      yearRows.push(row);
    } else {
      grouped.set(year, [row]);
    }
  }
  return new Map([...grouped].sort(([a], [b]) => a - b));
}

/** The salary records of one calendar year. Records of other years are ignored. */
function rowsOfYear<T extends { month: string }>(rows: readonly T[], year: number): T[] {
  return rows.filter(row => salaryMonthYear(row.month) === year);
}

/**
 * The share of a full-time position that a salary record stands for, as a fraction.
 *
 * `job_percentage` is `NOT NULL DEFAULT 100` in the database, so the missing-value branch is
 * defensive only (rows built by hand, or a future schema change): a missing or unreadable value
 * is treated as a full-time position. 50 is half of one.
 */
function jobFraction(row: HeadcountRecord): number {
  if (row.job_percentage === null || row.job_percentage === undefined) {
    return 1;
  }
  const percentage = Number(row.job_percentage);
  return Number.isFinite(percentage) ? percentage / 100 : 1;
}

/** Whether a record is an employed month: it has a base salary. */
function isEmployedMonth(row: HeadcountRecord): boolean {
  return amount(row.base_salary) !== 0;
}

/**
 * The weighted annual headcount of `year`, the figure of form 973 field (13) (סך עובדים בחברה):
 * the employment period times the job percentage, summed over the employees.
 *
 * Every salary record is one employee-month, so the headcount is
 *
 * ```
 * Σ (job_percentage / 100 over the year's employed months) / 12
 * ```
 *
 * An employee paid for all 12 months at 100% counts as 1; one who joined in July counts as 0.5; a
 * 50% position for the full year counts as 0.5. Records of other years are ignored, so the same
 * rows can be passed for several years. The result is not rounded.
 *
 * Which months are "employed" (footnote 13 counts the period employed):
 * - a month with no salary record (unpaid leave, for example) is not employed;
 * - a settlement-only record, with no base salary (null or 0), is not employed either: a vacation
 *   takeout or recovery paid after the employee left is pay for a past period, not a month of
 *   work. It still counts in {@link employerCostTotal}, because the cost is real.
 *
 * Returns `null` when the year has no salary records at all, which is not the same as a headcount
 * of 0: the books do not cover that year, so the caller should fall back to the profile's
 * baseline. A year whose records are all settlement-only, or all at 0%, gives 0.
 */
export function weightedHeadcount(rows: readonly HeadcountRecord[], year: number): number | null {
  const yearRows = rowsOfYear(rows, year);
  if (yearRows.length === 0) {
    return null;
  }
  const fractions = yearRows
    .filter(isEmployedMonth)
    .reduce((sum, row) => sum + jobFraction(row), 0);
  return fractions / 12;
}

/**
 * The total employer cost of `year`: the sum of {@link employerCostOfSalaryRecord} over the
 * records of that year (form 973 Part E rows 33 and 34, Israel side). Records of other years
 * are ignored. The result is not rounded.
 *
 * Every record counts, settlement-only ones included, since the employer really paid them (unlike
 * {@link weightedHeadcount}, which counts employed months only).
 *
 * Returns `null` when the year has no salary records at all, so the caller can tell "the books do
 * not cover this year" from a cost of 0 and fall back to the profile's baseline.
 */
export function employerCostTotal(
  rows: readonly (EmployerCostRecord & { month: string })[],
  year: number,
): number | null {
  const yearRows = rowsOfYear(rows, year);
  if (yearRows.length === 0) {
    return null;
  }
  return yearRows.reduce((sum, row) => sum + employerCostOfSalaryRecord(row), 0);
}

/**
 * The number of distinct calendar months of `year` that have at least one salary record, from 0 to
 * 12. It is 0 when the year has no records.
 *
 * This is the input of the partial-year check of form 973 Part E: {@link weightedHeadcount} and
 * {@link employerCostTotal} are only `null` for a year without any record, so when the books hold
 * just some months (salaries imported from July, say) they silently give about half of the real
 * figure. A count below 12 tells the caller that the figures cover part of the year.
 *
 * Every record counts, settlement-only ones included: the question is whether the payroll import
 * covers the month, not whether anyone was employed in it. Employed months are deliberately not
 * what is counted. A month without records can be genuine (the company had no employees) or
 * missing data, and the books cannot tell which, so the caller warns about it instead of treating
 * it as missing.
 *
 * Months are distinct: several employees in one month are one month. A `yyyy-mm-dd` value is read
 * by its `yyyy-mm` prefix, like {@link salaryMonthYear} does. Records of other years are ignored,
 * so the same rows can be passed for several years, and so are records whose month cannot be read
 * (as in {@link byYear}), including a month number outside 01-12.
 */
export function monthsWithSalaryRecords(rows: readonly { month: string }[], year: number): number {
  const months = new Set<number>();
  for (const row of rowsOfYear(rows, year)) {
    // A month number outside 01-12 (`2024-00`, `2024-13`) is skipped on purpose, so the count never
    // exceeds 12. `weightedHeadcount` and `employerCostTotal` still count such a record, since
    // `rowsOfYear` checks the year only. The `month` column never holds one, so the difference is
    // harmless.
    const monthNumber = Number(row.month.slice(5, 7));
    if (monthNumber >= 1 && monthNumber <= 12) {
      months.add(monthNumber);
    }
  }
  return months.size;
}
