import { describe, expect, it } from 'vitest';
import {
  buildForm102,
  buildForm106,
  buildForm126,
  calculateMonths,
  calculatePayslip,
  PayrollInputError,
  runPayrollMonth,
  type Employee,
} from '../src/index.js';
import { man, months, pension, salaryMonth, trainingFund, woman } from './helpers.js';

const shareholder: Employee = {
  id: 'emp-c',
  gender: 'male',
  birthDate: '1980-01-01',
  startDate: '2015-01-01',
  controllingShareholder: true,
};
const minor: Employee = {
  id: 'emp-d',
  gender: 'female',
  birthDate: '2009-09-01',
  startDate: '2026-01-01',
  jobPercentage: 50,
};

describe('Form 102', () => {
  const slips = [
    calculatePayslip(salaryMonth(man, '2026-05', 20000, { funds: { pension } })),
    calculatePayslip(salaryMonth(woman, '2026-05', 5000, { funds: { pension } })),
    calculatePayslip(salaryMonth(shareholder, '2026-05', 30000, { funds: { pension } })),
    calculatePayslip(salaryMonth(minor, '2026-05', 3000)),
  ];
  const form = buildForm102('2026-05', slips);

  it('puts each employee in their column', () => {
    expect(form.bituachLeumi.regular.employeeCount).toBe(2);
    expect(form.bituachLeumi.controllingShareholders.employeeCount).toBe(1);
    expect(form.bituachLeumi.other.employeeCount).toBe(1);
    expect(form.bituachLeumi.regular.totalWages).toBe(25000);
    expect(form.bituachLeumi.regular.wagesInReducedBand).toBe(12703);
  });

  it('computes contributions on the column sums, not the sum of rounded payslips', () => {
    // employee: 12,703 × 4.27% + 12,297 × 12.17%; employer: 12,703 × 4.51% + 12,297 × 7.6%
    const raw = 12703 * 0.0427 + 12297 * 0.1217 + 12703 * 0.0451 + 12297 * 0.076;
    expect(form.bituachLeumi.regular.contributions).toBe(Math.round(raw));
    const col = form.bituachLeumi.regular.payslipSum;
    expect(Math.abs(col.total - form.bituachLeumi.regular.contributions)).toBeLessThanOrEqual(3);
    // minors: employer only, 0.61%
    expect(form.bituachLeumi.other.contributions).toBe(18);
    expect(form.bituachLeumi.totalContributions).toBe(
      form.bituachLeumi.regular.contributions +
        form.bituachLeumi.controllingShareholders.contributions +
        form.bituachLeumi.other.contributions,
    );
  });

  it('income tax part', () => {
    expect(form.incomeTax.employeeCount).toBe(4);
    expect(form.incomeTax.totalSalaries).toBe(58000);
    expect(form.incomeTax.taxWithheld).toBe(slips.reduce((a, s) => a + s.incomeTax.amount, 0));
  });

  it('ignores payslips of other months', () => {
    const other = calculatePayslip(salaryMonth(man, '2026-04', 20000));
    expect(buildForm102('2026-05', [...slips, other]).incomeTax.employeeCount).toBe(4);
  });
});

describe('Form 106 and Form 126', () => {
  const slipsA = calculateMonths(
    months(2026).map(m => salaryMonth(man, m, 20000, { funds: { pension, trainingFund } })),
  );
  const slipsB = calculateMonths(
    months(2026, 7, 12).map(m =>
      salaryMonth({ ...woman, startDate: '2026-07-01' }, m, 10000, { funds: { pension } }),
    ),
  );

  it('Form 106 fields by their 1301 codes', () => {
    const f = buildForm106({
      employee: man,
      taxYear: 2026,
      payslips: slipsA,
      convalescenceReduction: 0,
    });
    expect(f.monthsWorked).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    // salary includes the training-fund excess (12 × 321.60 = 3,859)
    expect(f.fields['158']).toBe(243859);
    expect(f.fields['042']).toBe(slipsA.reduce((a, s) => a + s.incomeTax.amount, 0));
    expect(f.fields['045']).toBe(14400);
    expect(f.fields['244']).toBe(240000);
    expect(f.fields['248']).toBe(12 * (1300 + 1666));
    expect(f.fields['218']).toBe(240000);
    expect(f.other.creditPoints).toBe(27);
    expect(f.other.trainingFundEmployer).toBe(18000);
    const spouse = buildForm106({
      employee: man,
      taxYear: 2026,
      payslips: slipsA,
      spouse: 'other',
    });
    expect(spouse.fields['172']).toBe(243859);
    expect(spouse.fields['086']).toBe(14400);
    expect(spouse.fields['158']).toBeUndefined();
  });

  it('Form 126: an employee record each, month records and a summary', () => {
    const f = buildForm126({
      taxYear: 2026,
      employer: { name: 'Example Ltd' },
      employees: [
        { employee: man, payslips: slipsA },
        { employee: woman, payslips: slipsB, taxCoordination: 1 },
      ],
    });
    expect(f.header).toEqual({ employerName: 'Example Ltd', employeeCount: 2 });
    expect(f.employees.map(e => e.taxCoordination)).toEqual([2, 1]);
    expect(f.months).toHaveLength(12);
    expect(f.months[0]).toMatchObject({ month: 1, employeeCount: 1, totalSalaries: 20000 });
    expect(f.months[6]).toMatchObject({ month: 7, employeeCount: 2, totalSalaries: 30000 });
    // the months report what the employees' records do: the training-fund excess is salary too
    expect(f.months[0].taxableSalaries).toBe(20322);
    expect(f.months.reduce((a, m) => a + m.taxableSalaries, 0)).toBeCloseTo(
      f.summary.taxableSalaries,
      2,
    );
    // what the month's Form 102 pays: the employees' deductions and the employer's share
    expect(f.months[6].nationalInsuranceAndHealth).toBe(
      [slipsA[6], slipsB[0]].reduce(
        (a, s) =>
          a + s.bituachLeumi.nationalInsurance + s.bituachLeumi.health + s.bituachLeumi.employer,
        0,
      ),
    );
    expect(f.summary.totalSalaries).toBe(12 * 20000 + 6 * 10000);
    expect(f.summary.taxWithheld).toBe(f.employees.reduce((a, e) => a + e.values.taxWithheld, 0));
    expect(f.summary.employeeRecords).toBe(2);
  });
});

describe('runPayrollMonth', () => {
  it('payslips, Form 102, fund deposits, transfers and what the employer pays', () => {
    const run = runPayrollMonth('2026-05', [
      {
        ...salaryMonth(
          { ...man, bankAccount: { bankCode: '12', branchCode: '600', accountNumber: '100000' } },
          '2026-05',
          20000,
        ),
        funds: { pension, trainingFund },
      },
      { ...salaryMonth(woman, '2026-05', 10000), funds: { pension } },
    ]);
    expect(run.payslips).toHaveLength(2);
    expect(run.fundDeposits.map(d => [d.employeeId, d.fund])).toEqual([
      ['emp-a', 'pension'],
      ['emp-a', 'trainingFund'],
      ['emp-b', 'pension'],
    ]);
    expect(run.fundDeposits[0]).toMatchObject({
      wage: 20000,
      employee: 1200,
      employer: 1300,
      severance: 1666,
      total: 4166,
    });
    expect(run.bankTransfers[0]!.bankAccount?.bankCode).toBe('12');
    expect(run.payments.netSalaries).toBe(run.payslips[0]!.netToPay + run.payslips[1]!.netToPay);
    expect(run.payments.total).toBe(
      run.payments.netSalaries +
        run.payments.bituachLeumi +
        run.payments.incomeTax +
        run.payments.pensionFunds +
        run.payments.trainingFunds,
    );
    // what leaves the employer = gross + employer costs (all in one month, nothing else deducted)
    const employerCost = run.payslips.reduce((a, s) => a + s.employerCost, 0);
    expect(Math.abs(run.payments.total - employerCost)).toBeLessThanOrEqual(3);
  });

  it('rejects inputs for another month and duplicate employees', () => {
    expect(() => runPayrollMonth('2026-05', [salaryMonth(man, '2026-04', 1000)])).toThrow(
      PayrollInputError,
    );
    expect(() =>
      runPayrollMonth('2026-05', [
        salaryMonth(man, '2026-05', 1000),
        salaryMonth(man, '2026-05', 1000),
      ]),
    ).toThrow(/twice/);
  });
});
