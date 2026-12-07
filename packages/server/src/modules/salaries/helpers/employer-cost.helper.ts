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
  travel_and_subsistence?: NumericField;
  social_security_amount_employer?: NumericField;
  pension_employer_amount?: NumericField;
  compensations_employer_amount?: NumericField;
  training_fund_employer_amount?: NumericField;
}

/** The columns of a salary record that headcount needs. */
export interface HeadcountRecord {
  month: string;
  /** Percentage of a full-time position (`numeric(5,2)`, 100 by default in the database). */
  job_percentage?: NumericField;
}

/** The parts of an employer's cost of one employee-month, as the salary ledger books them. */
export interface EmployerCostBreakdown {
  /**
   * Gross salary: base salary, global additional hours, bonus, gift, recovery, vacation takeout
   * and travel and subsistence.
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
 * `job_percentage` is a `numeric(5,2)` column that defaults to 100, so a missing or unreadable
 * value is treated as a full-time position, and 50 is half of one.
 */
function jobFraction(row: HeadcountRecord): number {
  if (row.job_percentage === null || row.job_percentage === undefined) {
    return 1;
  }
  const percentage = Number(row.job_percentage);
  return Number.isFinite(percentage) ? percentage / 100 : 1;
}

/**
 * The weighted annual headcount of `year`, the figure of form 973 field (13) (סך עובדים בחברה):
 * the employment period times the job percentage, summed over the employees.
 *
 * Every salary record is one employee-month, so the headcount is
 *
 * ```
 * Σ (job_percentage / 100 over the year's records) / 12
 * ```
 *
 * An employee paid for all 12 months at 100% counts as 1; one who joined in July counts as 0.5; a
 * 50% position for the full year counts as 0.5. `job_percentage` defaults to 100 when missing.
 * Records of other years are ignored, so the same rows can be passed for several years. The
 * result is not rounded.
 *
 * Note that a month in which an employee has no salary record (unpaid leave, for example) does
 * not count as employed.
 */
export function weightedHeadcount(rows: readonly HeadcountRecord[], year: number): number {
  const fractions = rowsOfYear(rows, year).reduce((sum, row) => sum + jobFraction(row), 0);
  return fractions / 12;
}

/**
 * The total employer cost of `year`: the sum of {@link employerCostOfSalaryRecord} over the
 * records of that year (form 973 Part E rows 33 and 34, Israel side). Records of other years
 * are ignored. The result is not rounded.
 */
export function employerCostTotal(
  rows: readonly (EmployerCostRecord & { month: string })[],
  year: number,
): number {
  return rowsOfYear(rows, year).reduce((sum, row) => sum + employerCostOfSalaryRecord(row), 0);
}
