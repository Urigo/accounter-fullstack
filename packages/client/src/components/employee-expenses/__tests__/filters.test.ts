import { describe, expect, it } from 'vitest';
import { EmployeeExpenseStatus } from '../../../gql/schema-types.js';
import { expensesVariables, readExpensesFilters } from '../expenses/filters.js';

const TODAY = new Date(2026, 11, 30);
const read = (address: string) => readExpensesFilters(new URLSearchParams(address), TODAY);

describe('the filters of the list of expenses', () => {
  it('starts with everything that waits for approval, however old', () => {
    const filters = read('');
    expect(filters).toEqual({
      tab: 'waiting',
      employeeId: null,
      tripId: null,
      where: 'all',
      from: null,
      to: null,
    });
    expect(expensesVariables(filters).filters).toEqual({
      statuses: [EmployeeExpenseStatus.Submitted],
      employeeIds: null,
      businessTripIds: null,
      onTrip: null,
      fromDate: null,
      toDate: null,
    });
  });

  it('starts a year back for what only grows, unless one trip is shown', () => {
    expect(read('status=paid').from).toBe('2025-12-01');
    expect(read('status=all').from).toBe('2025-12-01');
    expect(read('status=approved').from).toBeNull();
    expect(read('status=all&trip=t1').from).toBeNull();
  });

  it('keeps a date that was cleared empty', () => {
    expect(read('status=all&from=').from).toBeNull();
    expect(read('status=all&from=2026-01-01').from).toBe('2026-01-01');
  });

  it('asks for one employee, one trip, or only trips', () => {
    const { filters } = expensesVariables(
      read('status=all&employee=e1&trip=t1&where=trips&to=2026-06-30'),
    );
    expect(filters).toEqual({
      statuses: null,
      employeeIds: ['e1'],
      businessTripIds: ['t1'],
      onTrip: true,
      fromDate: null,
      toDate: '2026-06-30',
    });
    expect(expensesVariables(read('where=office')).filters.onTrip).toBe(false);
  });

  it('takes an address it does not know as no filter', () => {
    expect(read('status=whatever&where=nowhere')).toMatchObject({ tab: 'waiting', where: 'all' });
  });
});
