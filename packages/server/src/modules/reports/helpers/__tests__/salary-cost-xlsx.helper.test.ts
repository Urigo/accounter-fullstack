import { describe, expect, it } from 'vitest';
import { salaryCostSheets, type SalaryCostInput } from '../salary-cost-xlsx.helper.js';
import { writeAndRead } from './read-workbook.js';

type SalaryRecord = SalaryCostInput['records'][number];

function record(overrides: Partial<SalaryRecord>): SalaryRecord {
  return {
    month: '2024-01',
    employee_id: 'employee-1',
    employee: null,
    employment_type: 'SALARIED',
    controlling_shareholder: false,
    rnd_employee: null,
    job_percentage: '100.00',
    base_salary: '10000.00',
    global_additional_hours: null,
    bonus: null,
    gift: null,
    recovery: null,
    vacation_takeout: null,
    reserve_duty_pay: null,
    travel_and_subsistence: null,
    social_security_amount_employer: '700.00',
    pension_employer_amount: '650.00',
    compensations_employer_amount: '833.00',
    training_fund_employer_amount: '750.00',
    ...overrides,
  };
}

const INPUT: SalaryCostInput = {
  year: 2024,
  currency: 'ILS',
  records: [
    record({ month: '2024-02', bonus: '2000.00', rnd_employee: true }),
    record({ month: '2024-01', rnd_employee: true }),
    record({
      month: '2024-01',
      employee_id: 'employee-2',
      employee: 'Name on the salary record',
      job_percentage: '50.00',
      base_salary: '4000.00',
      controlling_shareholder: true,
    }),
  ],
  employees: [
    { business_id: 'employee-1', start_work_date: '2024-01-01', end_work_date: null },
  ],
  entities: [{ id: 'employee-1', name: 'Worker One' }],
};

describe('salaryCostSheets', () => {
  it("adds up each employee's year, by component", async () => {
    const { 'By employee': rows } = await writeAndRead(salaryCostSheets(INPUT));
    expect(rows).toHaveLength(3);
    expect(rows[1]).toMatchObject({
      Employee: 'Worker One',
      'Employee account ID': 'employee-1',
      'R&D employee': 'Yes',
      'Controlling shareholder': 'No',
      // the serial number of 1 January 2024
      'Start date': 45_292,
      'End date': null,
      'Months with a salary record': 2,
      // two full-time months of twelve
      'Full-time positions in the year': 0.17,
      'Base salary (ILS)': 20_000,
      'Bonus (ILS)': 2000,
      'Gross salary (ILS)': 22_000,
      'National insurance, employer (ILS)': 1400,
      'Pension, employer (ILS)': 1300,
      'Severance, employer (ILS)': 1666,
      'Training fund, employer (ILS)': 1500,
      'Total employer cost (ILS)': 27_866,
    });
  });

  it('falls back to the name on the salary record, and leaves an unstated flag empty', async () => {
    const { 'By employee': rows } = await writeAndRead(salaryCostSheets(INPUT));
    expect(rows[0]).toMatchObject({
      Employee: 'Name on the salary record',
      'R&D employee': null,
      'Controlling shareholder': 'Yes',
      'Start date': null,
      'Total employer cost (ILS)': 6933,
    });
  });

  it('ends both sheets with the same totals, and lists the months in order', async () => {
    const sheets = await writeAndRead(salaryCostSheets(INPUT));
    const totals = { Employee: 'Total', 'Total employer cost (ILS)': 34_799 };
    expect(sheets['By employee'].at(-1)).toMatchObject({ ...totals, 'Employee account ID': null });
    expect(sheets['By month'].at(-1)).toMatchObject({ ...totals, Month: null });
    expect(sheets['By month'].slice(0, -1).map(row => [row['Employee'], row['Month']])).toEqual([
      ['Name on the salary record', '2024-01'],
      ['Worker One', '2024-01'],
      ['Worker One', '2024-02'],
    ]);
  });

  it('writes a file for a year with no salaries', async () => {
    const sheets = await writeAndRead(salaryCostSheets({ ...INPUT, records: [] }));
    expect(sheets['By employee']).toHaveLength(1);
    expect(sheets['By employee'][0]).toMatchObject({
      Employee: 'Total',
      'Total employer cost (ILS)': 0,
    });
  });
});
