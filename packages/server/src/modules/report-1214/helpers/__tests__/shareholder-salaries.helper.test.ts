import { describe, expect, it } from 'vitest';
import {
  shareholderSalaryTotals,
  type ShareholderSalaryRow,
} from '../shareholder-salaries.helper.js';

function row(overrides: Partial<ShareholderSalaryRow> = {}): ShareholderSalaryRow {
  return {
    employee_id: 'employee-1',
    month: '2024-01',
    base_salary: '10000',
    global_additional_hours: null,
    bonus: null,
    gift: null,
    recovery: null,
    vacation_takeout: null,
    reserve_duty_pay: null,
    travel_and_subsistence: null,
    ...overrides,
  } as ShareholderSalaryRow;
}

describe('shareholderSalaryTotals', () => {
  it('splits the gross salary of the year into months 1-9 and 10-12', () => {
    const totals = shareholderSalaryTotals(
      [
        row({ month: '2024-01' }),
        row({ month: '2024-09', bonus: '500.555', recovery: '100' } as never),
        row({ month: '2024-10' }),
        row({ month: '2024-12', gift: '250' } as never),
      ],
      2024,
    );
    expect(totals.get('employee-1')).toEqual({ months1To9: 20_600.56, months10To12: 20_250 });
  });

  it('keeps each employee apart, and ignores other years and unreadable months', () => {
    const totals = shareholderSalaryTotals(
      [
        row(),
        row({ employee_id: 'employee-2', month: '2024-11-01' }),
        row({ month: '2023-12' }),
        row({ month: '2024-13' }),
        row({ month: 'January' }),
      ],
      2024,
    );
    expect(Object.fromEntries(totals)).toEqual({
      'employee-1': { months1To9: 10_000, months10To12: 0 },
      'employee-2': { months1To9: 0, months10To12: 10_000 },
    });
  });
});
