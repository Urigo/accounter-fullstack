import { startOfMonth, subMonths } from 'date-fns';
import { EmployeeExpenseStatus, type EmployeeExpensesFilter } from '../../../gql/schema-types.js';
import { formatTimelessDateString, type TimelessDateString } from '../../../helpers/dates.js';

/** The filters of the bookkeeper's list of expenses, which live in the address. */

/** What the bookkeeper has to do with them, not a status each. */
export const EXPENSE_TABS = ['waiting', 'approved', 'paid', 'rejected', 'all'] as const;
export type ExpenseTab = (typeof EXPENSE_TABS)[number];

export type ExpensesFilters = {
  tab: ExpenseTab;
  employeeId: string | null;
  tripId: string | null;
  where: 'all' | 'trips' | 'office';
  from: TimelessDateString | null;
  to: TimelessDateString | null;
};

export const EXPENSES_PARAMS = {
  tab: 'status',
  employeeId: 'employee',
  tripId: 'trip',
  where: 'where',
  from: 'from',
  to: 'to',
} as const satisfies Record<keyof ExpensesFilters, string>;

const STATUSES: Record<ExpenseTab, EmployeeExpenseStatus[] | null> = {
  waiting: [EmployeeExpenseStatus.Submitted],
  approved: [EmployeeExpenseStatus.Approved],
  paid: [EmployeeExpenseStatus.Paid],
  rejected: [EmployeeExpenseStatus.Rejected],
  all: null,
};

/**
 * The first day shown when nobody chose one. What waits for somebody is shown whole, however old;
 * what is finished only grows, so it starts a year back, which the date field says.
 */
export function defaultFrom(
  { tab, tripId }: Pick<ExpensesFilters, 'tab' | 'tripId'>,
  today: Date,
): TimelessDateString | null {
  return (tab === 'paid' || tab === 'all') && !tripId
    ? formatTimelessDateString(startOfMonth(subMonths(today, 12)))
    : null;
}

/** An empty `from` in the address means that the user cleared the date. */
export function readExpensesFilters(
  params: URLSearchParams,
  today: Date = new Date(),
): ExpensesFilters {
  const get = (name: keyof ExpensesFilters) => params.get(EXPENSES_PARAMS[name]);
  const tab = EXPENSE_TABS.find(value => value === get('tab')) ?? 'waiting';
  const tripId = get('tripId') || null;
  const where = get('where');
  return {
    tab,
    employeeId: get('employeeId') || null,
    tripId,
    where: where === 'trips' || where === 'office' ? where : 'all',
    from:
      get('from') === null
        ? defaultFrom({ tab, tripId }, today)
        : ((get('from') || null) as TimelessDateString | null),
    to: (get('to') || null) as TimelessDateString | null,
  };
}

export function expensesVariables(filters: ExpensesFilters): { filters: EmployeeExpensesFilter } {
  return {
    filters: {
      statuses: STATUSES[filters.tab],
      employeeIds: filters.employeeId ? [filters.employeeId] : null,
      businessTripIds: filters.tripId ? [filters.tripId] : null,
      onTrip: filters.where === 'all' ? null : filters.where === 'trips',
      fromDate: filters.from,
      toDate: filters.to,
    },
  };
}
