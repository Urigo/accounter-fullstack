import { describe, expect, it } from 'vitest';
import type { YearMonth } from '../month.helper.js';
import {
  auditHistory,
  buildPayslipInput,
  calculateWorkerMonth,
  componentsOf,
  emptyYtdState,
  entitledCreditPoints,
  form102Totals,
  type PayslipResult,
  recordedPayslipOf,
  type YtdState,
} from '../payroll-engine.js';
import { buildYtdState } from '../ytd-state.helper.js';
import { SECOND_WORKER_ID, taxProfile, workerMonth } from './payroll-fixtures.js';

const ytd2026 = emptyYtdState(2026);

describe('buildPayslipInput', () => {
  it('maps the terms and the month inputs to calculator pay items', () => {
    const { input } = buildPayslipInput(
      workerMonth({
        terms: {
          globalOvertimeAmount: 1500,
          globalOvertimePensionable: true,
          allowances: [{ code: 'PHONE', amount: 100, pensionable: false, taxable: true }],
          benefits: [{ code: 'CAR', value: 2000 }],
        },
        inputs: {
          payItems: [
            { code: 'DIFFERENCE', amount: 400, pensionable: true, taxable: true },
            { code: 'GIFT', amount: 500, pensionable: false, taxable: true },
            { code: 'RECOVERY', amount: 1000, pensionable: false, taxable: true },
            { code: 'EXPENSES', amount: 50, pensionable: false, taxable: false },
          ],
          benefitValues: [{ code: 'MEALS', value: 300 }],
          reserveDutyPay: 2500,
        },
      }),
      ytd2026,
    );
    expect(input.payItems).toEqual([
      { code: 'BASE_SALARY', amount: 12_000 },
      { code: 'GLOBAL_OVERTIME', amount: 1500, flags: { pensionable: true } },
      { code: 'PHONE_ALLOWANCE', amount: 100, flags: { pensionable: false } },
      { code: 'WAGE_DIFFERENCES', amount: 400, flags: { pensionable: true } },
      { code: 'HOLIDAY_GIFT', amount: 500, flags: { pensionable: false } },
      { code: 'CONVALESCENCE', amount: 1000, flags: { pensionable: false } },
      {
        code: 'EXPENSES',
        amount: 50,
        flags: { pensionable: false, taxable: false, insurable: false },
      },
      { code: 'RESERVE_DUTY_PAY', amount: 2500 },
    ]);
    expect(input.benefits).toEqual([
      { code: 'CAR', value: 2000 },
      { code: 'MEALS', value: 300 },
    ]);
    expect(input.employee).toMatchObject({
      gender: 'male',
      payBasis: 'monthly',
      jobPercentage: 100,
      workDaysPerWeek: 5,
    });
    expect(input.funds?.pension).toMatchObject({
      employeePct: 6,
      employerPct: 6.5,
      severancePct: 8.33,
      section14: true,
    });
  });

  it('prorates a monthly salary by calendar days in the month of joining', () => {
    const { input, warnings } = buildPayslipInput(
      workerMonth({
        month: '2026-03',
        startDate: '2026-03-17',
        terms: { globalOvertimeAmount: 3100 },
      }),
      ytd2026,
    );
    // 15 of 31 days
    expect(input.payItems[0]).toEqual({ code: 'BASE_SALARY', amount: 5806.45 });
    expect(input.payItems[1]).toMatchObject({ code: 'GLOBAL_OVERTIME', amount: 1500 });
    expect(warnings.join(' ')).toContain('15 of 31 days');
  });

  it('pays an hourly worker the hours entered at the rate of the terms', () => {
    const { input } = buildPayslipInput(
      workerMonth({ terms: { payBasis: 'HOURLY', baseSalary: 60 }, inputs: { workHours: 100 } }),
      ytd2026,
    );
    expect(input.payItems).toEqual([
      { code: 'HOURLY_WAGE', amount: 6000, quantity: 100, rate: 60 },
    ]);
    expect(input.employee).toMatchObject({ payBasis: 'hourly', rate: 60 });
  });

  it('gives the tax profile as Form 101 facts', () => {
    const { input } = buildPayslipInput(
      workerMonth({
        gender: 'female',
        taxProfile: taxProfile({
          children: [
            { birthDate: '2022-04-01', inCustody: true, receivesChildAllowance: true, disabled: false },
          ],
          degrees: [{ kind: 'BACHELOR', completedOn: '2024-06-30' }],
        }),
      }),
      ytd2026,
    );
    expect(input.creditPoints).toBeUndefined();
    expect(input.form101).toEqual({
      gender: 'female',
      resident: true,
      children: [{ birthDate: '2022-04-01', livesWithEmployee: true, disabled: false }],
      degrees: [{ kind: 'bachelor', completedYear: 2024 }],
    });
  });

  it('gives a sole parent, shared child costs and combat reserve days as Form 101 facts', () => {
    const { input } = buildPayslipInput(
      workerMonth({
        taxProfile: taxProfile({
          maritalStatus: 'WIDOWED',
          soleParent: true,
          childMaintenancePercent: 50,
          combatReserveDaysPreviousYear: 62,
        }),
      }),
      ytd2026,
    );
    expect(input.form101).toMatchObject({
      soleParent: true,
      childMaintenanceShare: 0.5,
      combatReserveDaysPreviousYear: 62,
    });
  });

  it('gives a point for alimony only to an employee who is married now, and says so otherwise', () => {
    const built = (maritalStatus: string | null) =>
      buildPayslipInput(
        workerMonth({ taxProfile: taxProfile({ maritalStatus, paysAlimony: true }) }),
        ytd2026,
      );
    const alimony = expect.stringContaining('Alimony gives no credit point');
    expect(built('MARRIED').input.form101).toMatchObject({ paysAlimonyRemarried: true });
    expect(built('MARRIED').warnings).not.toContainEqual(alimony);
    for (const status of ['DIVORCED', null]) {
      expect(built(status).input.form101).not.toHaveProperty('paysAlimonyRemarried');
      expect(built(status).warnings).toContainEqual(alimony);
    }
  });

  it('says that a discharge gives no points while the length of the service is missing', () => {
    const built = (
      profile: Parameters<typeof taxProfile>[0],
      worker: Parameters<typeof workerMonth>[0] = {},
    ) =>
      buildPayslipInput(
        workerMonth({
          month: '2026-01' as YearMonth,
          taxProfile: taxProfile({ dischargedSoldierRelease: '2025-06-30', ...profile }),
          ...worker,
        }),
        ytd2026,
      );
    const missing = expect.stringContaining('Discharged-soldier credit points are not given');
    expect(built({}).warnings).toContainEqual(missing);
    // the length is not guessed
    expect(built({}).input.form101?.dischargedSoldier?.serviceMonths).toBe(0);

    // a length that was entered, also one that is too short for the credit
    for (const militaryServiceMonths of [32, 6]) {
      expect(built({ militaryServiceMonths }).warnings).not.toContainEqual(missing);
    }
    // the credit is for the 36 months after the month of the discharge
    for (const dischargedSoldierRelease of ['2023-01-01', '2025-12-31']) {
      expect(built({ dischargedSoldierRelease }).warnings).toContainEqual(missing);
    }
    for (const dischargedSoldierRelease of ['2022-12-31', '2026-01-01', null]) {
      expect(built({ dischargedSoldierRelease }).warnings).not.toContainEqual(missing);
    }
    // they ended in June: December's payslip still makes up for the months until then, but not for
    // months before the employee started here
    const ended = { dischargedSoldierRelease: '2023-06-15' };
    const december = { month: '2026-12' as YearMonth };
    expect(built(ended, december).warnings).toContainEqual(missing);
    expect(built(ended, { ...december, startDate: '2026-07-01' }).warnings).not.toContainEqual(
      missing,
    );
    expect(
      built({ dischargedSoldierRelease: '2022-12-31' }, december).warnings,
    ).not.toContainEqual(missing);
    // the points do not come from Form 101
    for (const elsewhere of [{ authorityCreditPoints: 4 }, { mainEmployer: false }]) {
      expect(built(elsewhere).warnings).not.toContainEqual(missing);
    }
  });

  it('uses the credit points the Tax Authority granted instead of Form 101', () => {
    const { input } = buildPayslipInput(
      workerMonth({ taxProfile: taxProfile({ authorityCreditPoints: 4 }) }),
      ytd2026,
    );
    expect(input.creditPoints).toBe(4);
    expect(input.form101).toBeUndefined();
  });

  it('applies a coordination certificate: its fixed rate and its credit points', () => {
    const { input } = buildPayslipInput(
      workerMonth({
        taxProfile: taxProfile({
          mainEmployer: false,
          coordinationCertificates: [
            {
              validFrom: '2026-01-01',
              validTo: '2026-12-31',
              taxRate: 20,
              creditPointsHere: 0,
            },
          ],
        }),
      }),
      ytd2026,
    );
    expect(input.taxCoordination).toEqual({ kind: 'fixedRate', ratePct: 20 });
    expect(input.creditPoints).toBe(0);
    expect(input.bituachLeumi).toEqual({ noReducedBand: true });
  });

  it('taxes a secondary job without a certificate at the maximum rate', () => {
    const { input, warnings } = buildPayslipInput(
      workerMonth({ taxProfile: taxProfile({ mainEmployer: false }) }),
      ytd2026,
    );
    expect(input.taxCoordination).toEqual({ kind: 'maximumRate' });
    expect(input.form101).toBeUndefined();
    expect(warnings.join(' ')).toContain('maximum rate');
  });

  it('joins another employer salary when this is the main employer', () => {
    const { input } = buildPayslipInput(
      workerMonth({ inputs: { otherEmployerSalary: 5000, otherEmployerTax: 600 } }),
      ytd2026,
    );
    expect(input.taxCoordination).toEqual({
      kind: 'combined',
      otherEmployerTaxableIncome: 5000,
      otherEmployerTaxWithheld: 600,
    });
  });
});

describe('calculateWorkerMonth', () => {
  it('splits the gross into the salary record columns and keeps the calculator result', () => {
    const payslip = calculateWorkerMonth(
      workerMonth({
        terms: { globalOvertimeAmount: 1000 },
        inputs: {
          payItems: [
            { code: 'BONUS', amount: 2000, pensionable: false, taxable: true },
            { code: 'TRAVEL', amount: 300, pensionable: false, taxable: true },
            { code: 'DIFFERENCE', amount: 400, pensionable: true, taxable: true },
          ],
        },
      }),
      ytd2026,
    );
    expect(payslip.components).toEqual({
      base: 12_000,
      globalOvertime: 1000,
      bonus: 2000,
      gift: 0,
      recovery: 0,
      vacationPayout: 0,
      travel: 300,
      reserveDuty: 0,
      other: 400,
    });
    expect(payslip.gross).toBe(15_700);
    expect(payslip.net).toBeCloseTo(
      payslip.gross -
        payslip.incomeTax -
        payslip.nationalInsuranceEmployee -
        payslip.healthInsurance -
        payslip.pensionEmployee -
        payslip.trainingFundEmployee,
      2,
    );
    expect(payslip.netToPay).toBe(payslip.net);
    expect(payslip.engine.netSalary).toBe(payslip.net);
    expect(payslip.creditPoints).toBe(2.25);
    expect(payslip.ytd.payslips).toBe(1);
    expect(payslip.ytd.gross).toBe(15_700);
    expect(payslip.ytd.lastMonth).toBe('2026-01');
  });

  it('continues the next month from the state the payslip carries', () => {
    const january = calculateWorkerMonth(workerMonth(), ytd2026);
    const february = calculateWorkerMonth(workerMonth({ month: '2026-02' }), january.ytd);
    expect(february.ytd.payslips).toBe(2);
    expect(february.ytd.gross).toBe(24_000);
    expect(february.ytd.incomeTax).toBeCloseTo(january.incomeTax + february.incomeTax, 2);
    expect(february.ytd.creditPointsApplied).toBe(4.5);
    // the same pay again gives about the same tax: the cumulative method only evens out rounding
    expect(Math.abs(february.incomeTax - january.incomeTax)).toBeLessThanOrEqual(5);
  });

  it('keeps reimbursements out of the gross and in the net to pay', () => {
    const payslip = calculateWorkerMonth(
      workerMonth({
        inputs: {
          payItems: [{ code: 'REIMBURSEMENT', amount: 250, pensionable: false, taxable: false }],
        },
      }),
      ytd2026,
    );
    expect(payslip.gross).toBe(12_000);
    expect(payslip.components.base).toBe(12_000);
    expect(payslip.netToPay).toBeCloseTo(payslip.net + 250, 2);
    expect(payslip.warnings.join(' ')).toContain('expense refunds of 250');
  });

  it('includes the employer disability insurance in the employer pension deposit', () => {
    const base = workerMonth();
    const payslip = calculateWorkerMonth(
      workerMonth({ pension: { ...base.pension!, disabilityRate: 1 } }),
      ytd2026,
    );
    expect(payslip.engine.pension.disability).toBe(120);
    expect(payslip.pensionEmployer).toBeCloseTo(payslip.engine.pension.employer + 120, 2);
  });

  it('accrues vacation and sick days from zero for a worker hired this month', () => {
    const payslip = calculateWorkerMonth(
      workerMonth({ startDate: '2026-01-04', inputs: { vacationDays: 1 } }),
      ytd2026,
    );
    expect(payslip.vacationAccrued).toBeGreaterThan(0);
    expect(payslip.vacationBalance).toBeCloseTo(payslip.vacationAccrued! - 1, 4);
    expect(payslip.sickBalance).toBe(1.5);
  });

  it('leaves the balances unknown for a worker hired earlier with no history, instead of starting from 0', () => {
    const payslip = calculateWorkerMonth(workerMonth({ inputs: { vacationDays: 1 } }), ytd2026);
    expect(payslip.vacationAccrued).toBeGreaterThan(0);
    expect(payslip.vacationBalance).toBeNull();
    expect(payslip.sickBalance).toBeNull();
  });

  it('turns calculator input errors into a GraphQL error', () => {
    // a state that already includes the month
    expect(() =>
      calculateWorkerMonth(workerMonth(), { ...ytd2026, lastMonth: '2026-01' }),
    ).toThrow(expect.objectContaining({ extensions: { code: 'PAYROLL_INPUT_INVALID' } }));
  });
});

describe('entitledCreditPoints', () => {
  it('gives the basic points of a resident by gender', () => {
    expect(entitledCreditPoints(workerMonth(), '2026-01')).toBe(2.25);
    expect(entitledCreditPoints(workerMonth({ gender: 'female' }), '2026-01')).toBe(2.75);
  });

  it('gives no points in a secondary job and the granted points when there are some', () => {
    expect(
      entitledCreditPoints(workerMonth({ taxProfile: taxProfile({ mainEmployer: false }) }), '2026-03'),
    ).toBe(0);
    expect(
      entitledCreditPoints(
        workerMonth({ taxProfile: taxProfile({ authorityCreditPoints: 3.5 }) }),
        '2026-03',
      ),
    ).toBe(3.5);
  });
});

describe('form102Totals', () => {
  it('sums the month and counts controlling shareholders apart', () => {
    const first = calculateWorkerMonth(workerMonth(), ytd2026);
    const second = calculateWorkerMonth(
      workerMonth({
        workerId: SECOND_WORKER_ID,
        controllingShareholder: true,
        terms: { baseSalary: 20_000 },
      }),
      ytd2026,
    );
    const totals = form102Totals('2026-01', [first, second]);
    expect(totals).toMatchObject({
      employeeCount: 2,
      controllingShareholderCount: 1,
      // insurable income: the pay and the taxed training-fund excess of the higher salary
      nationalInsuranceBase: first.insurableIncome + second.insurableIncome,
      incomeTax: first.incomeTax + second.incomeTax,
    });
    expect(totals!.nationalInsuranceEmployee).toBeCloseTo(
      first.nationalInsuranceEmployee + second.nationalInsuranceEmployee,
      2,
    );
    expect(totals!.totalContributions).toBeGreaterThan(0);
    expect(form102Totals('2026-03', [])).toBeNull();
  });
});

describe('auditHistory', () => {
  const months = ['2026-01', '2026-02', '2026-03'] as const;
  function history(tamper?: (payslip: PayslipResult) => PayslipResult) {
    let ytd = ytd2026;
    return months.map(month => {
      const worker = workerMonth({ month });
      const ytdBefore = ytd;
      const payslip = calculateWorkerMonth(worker, ytdBefore);
      ytd = payslip.ytd;
      return {
        worker,
        recorded: recordedPayslipOf(month === '2026-02' && tamper ? tamper(payslip) : payslip),
        // the months after the first carry on from what was recorded before them
        ytdBefore: month === '2026-01' ? ytdBefore : null,
      };
    });
  }

  it('finds nothing wrong in payslips it calculated itself', () => {
    const findings = auditHistory(history());
    expect(findings.filter(finding => finding.severity === 'ERROR')).toEqual([]);
  });

  it('reports a recorded figure that differs from the recalculation', () => {
    const findings = auditHistory(
      history(payslip => ({ ...payslip, incomeTax: payslip.incomeTax + 300 })),
    );
    const finding = findings.find(f => f.month === '2026-02' && f.severity !== 'INFO');
    expect(finding).toBeDefined();
    expect(finding!.workerId).toBe(workerMonth().workerId);
    expect(['ERROR', 'WARNING']).toContain(finding!.severity);
  });

  it('checks a payslip that makes up for a month left out against a state of its own', () => {
    const worker = (month: YearMonth) => workerMonth({ month, startDate: '2026-06-01' });
    const [june, july] = (['2026-06', '2026-07'] as const).map(month =>
      calculateWorkerMonth(worker(month), ytd2026),
    );
    const madeUp = buildYtdState({
      month: '2026-08',
      // July was finalized before June was stored
      payslips: [july, june],
      salaryRows: [],
      context: { startDate: '2026-06-01' },
    });
    const august = calculateWorkerMonth(worker('2026-08'), madeUp);
    const september = calculateWorkerMonth(worker('2026-09'), august.ytd);

    const wrongMonths = (augustFrom: YtdState | null) => {
      const findings = auditHistory(
        [june, july, august, september].map(payslip => ({
          worker: worker(payslip.month),
          recorded: recordedPayslipOf(payslip),
          ytdBefore: { '2026-06': ytd2026, '2026-08': augustFrom }[payslip.month as string] ?? null,
        })),
      );
      return [
        ...new Set(findings.filter(({ severity }) => severity !== 'INFO').map(({ month }) => month)),
      ];
    };
    // July's payslip is the one that is off, not the one that makes up for it
    expect(wrongMonths(madeUp)).toEqual(['2026-07']);
    expect(wrongMonths(null)).toContain('2026-08');
  });
});

describe('componentsOf', () => {
  it('leaves reimbursements out and puts unknown codes in other', () => {
    expect(
      componentsOf([
        { code: 'BASE_SALARY', label: 'Base', amount: 100 },
        { code: 'REIMBURSEMENT', label: 'Expenses', amount: 50 },
        { code: 'COMMISSION', label: 'Commission', amount: 20 },
        { code: 'VACATION_REDEMPTION', label: 'Vacation', amount: 30 },
      ]),
    ).toEqual({
      base: 100,
      globalOvertime: 0,
      bonus: 0,
      gift: 0,
      recovery: 0,
      vacationPayout: 30,
      travel: 0,
      reserveDuty: 0,
      other: 20,
    });
  });
});
