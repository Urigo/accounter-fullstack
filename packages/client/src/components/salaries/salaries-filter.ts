import { z } from 'zod';
import type { TimelessDateString } from '../../helpers/dates.js';
import { splitMonth, toPayrollMonth, type PayrollMonth } from '../../helpers/payroll.js';
import type { SalariesQuery$variables } from '../../relay/__generated__/SalariesQuery.graphql.js';
import { decodeFilters } from '../../router/routes.js';

/** The URL parameter the filter is kept in, as before the rebuild, so old links still work. */
export const SALARIES_FILTER_PARAM = 'salariesFilters';

const filterSchema = z.object({
  fromDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  toDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  employeeIDs: z.array(z.string()).optional(),
});
export type SalariesFilter = z.infer<typeof filterSchema>;

export function readSalariesFilter(searchParams: URLSearchParams): SalariesFilter {
  return decodeFilters(searchParams.get(SALARIES_FILTER_PARAM), filterSchema);
}

/** The months the screen shows: those of the filter, or January of this year to this month. */
export function salariesMonths(
  { fromDate, toDate }: SalariesFilter,
  today = new Date(),
): { fromMonth: PayrollMonth; toMonth: PayrollMonth } {
  const firstOfYear = toPayrollMonth(new Date(today.getFullYear(), 0, 1));
  return {
    fromMonth: (fromDate?.slice(0, 7) ?? firstOfYear) as PayrollMonth,
    toMonth: (toDate?.slice(0, 7) ?? toPayrollMonth(today)) as PayrollMonth,
  };
}

export function lastDayOf(month: PayrollMonth): TimelessDateString {
  const [year, monthNumber] = splitMonth(month);
  const day = new Date(year, monthNumber, 0).getDate();
  return `${month}-${String(day).padStart(2, '0')}` as TimelessDateString;
}

/** What the screen asks the server for, for a filter. */
export function salariesVariables(filter: SalariesFilter): SalariesQuery$variables {
  const { fromMonth, toMonth } = salariesMonths(filter);
  return {
    fromDate: `${fromMonth}-01` as TimelessDateString,
    toDate: lastDayOf(toMonth),
    employeeIDs: filter.employeeIDs?.length ? filter.employeeIDs : undefined,
  };
}
