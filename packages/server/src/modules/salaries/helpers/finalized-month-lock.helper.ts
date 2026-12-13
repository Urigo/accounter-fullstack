import { GraphQLError } from 'graphql';

/** Error code of a change refused because the month's payroll run is finalized. */
export const SALARY_MONTH_FINALIZED_CODE = 'SALARY_MONTH_FINALIZED';

/** The part of a `payroll_runs` row the lock decision needs. */
export type PayrollRunStatusRow = { month: string; status: string };

/**
 * The months, sorted and without duplicates, among `months` whose payroll run is `FINALIZED`.
 * Months with no run, or a run that is not finalized yet, are not locked: they were paid outside
 * the payroll module, or are still being prepared, and finalizing writes their salary records.
 */
export function findFinalizedMonths(
  months: readonly string[],
  runs: readonly PayrollRunStatusRow[],
): string[] {
  const requested = new Set(months);
  const finalized = new Set<string>();
  for (const run of runs) {
    if (run.status === 'FINALIZED' && requested.has(run.month)) {
      finalized.add(run.month);
    }
  }
  return [...finalized].sort();
}

/** The error that names the locked months and says why the change is refused. */
export function finalizedMonthsError(months: readonly string[]): GraphQLError {
  const list = months.join(', ');
  const noun = months.length === 1 ? `month ${list}` : `months ${list}`;
  const verb = months.length === 1 ? 'is' : 'are';
  return new GraphQLError(
    `Salary records of ${noun} cannot be changed: the payroll ${months.length === 1 ? 'run' : 'runs'} of ${
      months.length === 1 ? 'that month' : 'those months'
    } ${verb} finalized, so ${months.length === 1 ? 'its' : 'their'} salary records are locked to ${
      months.length === 1 ? 'its' : 'their'
    } payslips. No correction run exists yet; the month stays locked by the finalized payroll run.`,
    { extensions: { code: SALARY_MONTH_FINALIZED_CODE, months: [...months] } },
  );
}

export function isFinalizedMonthsError(error: unknown): error is GraphQLError {
  return error instanceof GraphQLError && error.extensions?.code === SALARY_MONTH_FINALIZED_CODE;
}
