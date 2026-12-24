import { describe, expect, it } from 'vitest';
import {
  validateBituachLeumiMonthly,
  validateForm101,
  validateForm102,
  validateForm106,
  validateForm126,
  validatePayslip,
  validatePensionDepositFile,
} from '@accounter/israeli-payroll-forms';
import { calculateWorkerMonth, emptyYtdState, type PayslipResult } from '../payroll-engine.js';
import {
  bituachLeumiFileData,
  buildRunFiles,
  defaultPaymentDate,
  form101FormData,
  form102FormData,
  form102Reports,
  form106FormData,
  form126FormData,
  payslipFormData,
  pensionFileData,
  pensionFundCode,
  phoneDigits,
  renderPayrollForm,
  type RunWorker,
} from '../payroll-forms.js';
import {
  employer,
  formWorker,
  funds,
  SECOND_WORKER_ID,
  taxProfile,
  validIsraeliId,
  workerMonth,
} from './payroll-fixtures.js';

/** A year of payslips of one worker, January to `last`. */
function yearOfPayslips(last: number, overrides: Parameters<typeof workerMonth>[0] = {}) {
  const payslips: PayslipResult[] = [];
  let ytd = emptyYtdState(2026);
  for (let month = 1; month <= last; month++) {
    const payslip = calculateWorkerMonth(
      workerMonth({ ...overrides, month: `2026-${String(month).padStart(2, '0')}` as never }),
      ytd,
    );
    payslips.push(payslip);
    ytd = payslip.ytd;
  }
  return payslips;
}

const january = calculateWorkerMonth(
  workerMonth({
    inputs: {
      payItems: [{ code: 'REIMBURSEMENT', amount: 200, pensionable: false, taxable: false }],
      vacationDays: 1,
    },
  }),
  // known opening balances of 0, so the payslip shows its balances
  { ...emptyYtdState(2026), vacationBalance: 0, sickBalance: 0 },
);

describe('payslipFormData', () => {
  it('builds a payslip whose net is the transfer, reimbursements included', () => {
    const data = payslipFormData({
      employer: employer(),
      worker: formWorker(),
      payslip: january,
      funds,
    });
    expect(() => validatePayslip(data)).not.toThrow();
    expect(data.grossPay).toBe(12_000);
    expect(data.netPay).toBe(january.netToPay);
    expect(data.deductions.other).toEqual([{ description: expect.any(String), amount: -200 }]);
    expect(data.deductions.funds?.map(fund => fund.fundName)).toEqual([
      'Example Pension',
      'Example Training Fund',
    ]);
    expect(data.payment).toEqual({
      method: 'bank-transfer',
      bank: '12',
      branch: '601',
      account: '222333',
    });
    expect(data.balances?.vacation?.used).toBe(1);
  });

  it('pays by cheque when the worker has no bank account', () => {
    const data = payslipFormData({
      employer: employer(),
      worker: formWorker({ bankAccount: { bankNumber: null, branchNumber: null, accountNumber: null } }),
      payslip: january,
    });
    expect(data.payment).toEqual({ method: 'cheque' });
    expect(data.notes).toContain('No bank account on file: paid by cheque');
    expect(() => validatePayslip(data)).not.toThrow();
  });

  it('needs the deduction file number of the employer', () => {
    expect(() =>
      payslipFormData({
        employer: employer({ settings: null }),
        worker: formWorker(),
        payslip: january,
      }),
    ).toThrow(expect.objectContaining({ extensions: { code: 'PAYROLL_EMPLOYER_SETTINGS_MISSING' } }));
  });
});

describe('renderPayrollForm', () => {
  it('renders a payslip PDF', async () => {
    const pdf = await renderPayrollForm({
      form: 'PAYSLIP',
      employer: employer(),
      worker: formWorker(),
      payslip: january,
    });
    expect(Buffer.from(pdf.slice(0, 5)).toString()).toBe('%PDF-');
  });

  it('reports invalid data as PAYROLL_FORM_INVALID with the issues', async () => {
    await expect(
      renderPayrollForm({
        form: 'PAYSLIP',
        employer: employer(),
        worker: formWorker({ nationalId: '123456789' }),
        payslip: january,
      }),
    ).rejects.toMatchObject({
      extensions: {
        code: 'PAYROLL_FORM_INVALID',
        issues: [expect.stringContaining('employee.id')],
      },
    });
  });
});

describe('form101FormData', () => {
  it('fills Form 101 from the tax profile, children as counts by age', () => {
    const data = form101FormData({
      employer: employer(),
      worker: formWorker(),
      year: 2026,
      taxProfile: taxProfile({
        spouseHasIncome: false,
        children: [
          { birthDate: '2026-02-01', inCustody: true, receivesChildAllowance: true, disabled: false },
          { birthDate: '2023-05-01', inCustody: true, receivesChildAllowance: true, disabled: true },
          { birthDate: '2015-05-01', inCustody: false, receivesChildAllowance: false, disabled: false },
        ],
        degrees: [{ kind: 'MASTER', completedOn: '2020-07-01' }],
        dischargedSoldierRelease: '2025-01-31',
        militaryServiceMonths: 24,
      }),
    });
    expect(() => validateForm101(data)).not.toThrow();
    expect(data.exemptions).toMatchObject({
      israeliResident: true,
      spouseWithoutIncome: true,
      childrenInCustody: { bornInTaxYear: 1, age3: 1 },
      childrenNotInCustody: { age6To17: 1 },
      childrenWithDisabilities: { count: 1 },
      academicDegree: { kind: 'academic-degree', completionYear: 2020 },
      dischargedSoldier: { serviceStart: '2023-01-31', serviceEnd: '2025-01-31' },
    });
    expect(data.employee).toMatchObject({ maritalStatus: 'married', gender: 'male' });
  });

  it('ticks the sole parent, child costs, alimony and combat reservist items when they apply', () => {
    const exemptions = (profile: Parameters<typeof taxProfile>[0], year = 2026) => {
      const data = form101FormData({
        employer: employer(),
        worker: formWorker(),
        year,
        taxProfile: taxProfile(profile),
      });
      expect(() => validateForm101(data)).not.toThrow();
      return data.exemptions;
    };
    const home = {
      birthDate: '2015-05-01',
      inCustody: true,
      receivesChildAllowance: true,
      disabled: false,
    };
    const away = { ...home, inCustody: false, receivesChildAllowance: false };

    expect(exemptions({ soleParent: true, children: [home] })).toMatchObject({ soleParent: true });
    expect(exemptions({ soleParent: true, children: [away] })).not.toHaveProperty('soleParent');

    expect(exemptions({ childMaintenancePercent: 40, children: [away] })).toMatchObject({
      supportingChildrenNotInCustody: true,
    });
    expect(exemptions({ childMaintenancePercent: 40, children: [home] })).not.toHaveProperty(
      'supportingChildrenNotInCustody',
    );

    expect(exemptions({ paysAlimony: true })).toMatchObject({ alimonyToFormerSpouse: true });
    expect(exemptions({ paysAlimony: true, maritalStatus: 'DIVORCED' })).not.toHaveProperty(
      'alimonyToFormerSpouse',
    );

    expect(exemptions({ combatReserveDaysPreviousYear: 62 })).toMatchObject({
      reserveCombatant: { reserveDaysPreviousYear: 62 },
    });
    expect(exemptions({ combatReserveDaysPreviousYear: 62 }, 2025)).not.toHaveProperty(
      'reserveCombatant',
    );
  });
});

describe('form106FormData and form126FormData', () => {
  const payslips = yearOfPayslips(12);

  it('builds a valid Form 106 from the year', () => {
    const data = form106FormData({ employer: employer(), worker: formWorker(), year: 2026, payslips });
    expect(() => validateForm106(data)).not.toThrow();
    expect(data.monthsWorked).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(data.deductions.incomeTaxWithheld).toBeCloseTo(
      payslips.reduce((sum, p) => sum + p.incomeTax, 0),
      2,
    );
  });

  it('builds a Form 126 with a record for every month', () => {
    const partYear = yearOfPayslips(3, { workerId: SECOND_WORKER_ID, startDate: '2026-01-01' });
    const data = form126FormData({
      employer: employer(),
      year: 2026,
      workers: [
        { worker: formWorker(), payslips },
        {
          worker: formWorker({ id: SECOND_WORKER_ID, nationalId: validIsraeliId('23456789') }),
          payslips: partYear,
        },
      ],
    });
    expect(() => validateForm126(data)).not.toThrow();
    expect(data.months).toHaveLength(12);
    expect(data.months[0].employees).toBe(2);
    expect(data.months[11].employees).toBe(1);
    expect(data.employees[1].monthsWorked).toEqual([1, 2, 3]);
  });
});

describe('form102FormData', () => {
  it('splits each column into Bituach Leumi and health', () => {
    const second = calculateWorkerMonth(
      workerMonth({ workerId: SECOND_WORKER_ID, controllingShareholder: true }),
      emptyYtdState(2026),
    );
    const data = form102FormData({
      employer: employer(),
      month: '2026-01',
      payslips: [january, second],
    });
    expect(() => validateForm102(data)).not.toThrow();
    expect(data.nationalInsurance.regular.employees).toBe(1);
    expect(data.nationalInsurance.controllingShareholders?.employees).toBe(1);
    expect(data.nationalInsurance.regular.healthInsurance).toBe(january.healthInsurance);
    expect(data.incomeTax?.employees).toBe(2);
  });

  it('reports convalescence pay on its own, under report code 03', () => {
    const july = calculateWorkerMonth(
      workerMonth({
        month: '2026-07' as never,
        inputs: {
          payItems: [{ code: 'RECOVERY', amount: 2000, pensionable: false, taxable: true }],
        },
      }),
      emptyYtdState(2026),
    );
    const reports = form102Reports({ employer: employer(), month: '2026-07', payslips: [july] });
    expect(reports.map(report => report.reportCode)).toEqual(['01', '03']);
    const [current, additional] = reports;
    for (const report of reports) expect(() => validateForm102(report)).not.toThrow();
    expect(current.nationalInsurance.regular.totalWages).toBe(12_000);
    expect(additional.nationalInsurance.regular.totalWages).toBe(2000);
    expect(additional.incomeTax).toBeUndefined();
    // what the two reports ask for is what the payslip deducted and the employer owes, give or take
    // a shekel of rounding per report
    const asked = reports.reduce(
      (total, report) =>
        total +
        report.nationalInsurance.regular.nationalInsurance +
        report.nationalInsurance.regular.healthInsurance,
      0,
    );
    const deducted =
      july.nationalInsuranceEmployee + july.healthInsurance + july.nationalInsuranceEmployer;
    expect(Math.abs(asked - deducted)).toBeLessThanOrEqual(2);
    expect(
      additional.nationalInsurance.regular.healthInsurance +
        current.nationalInsurance.regular.healthInsurance,
    ).toBeCloseTo(july.healthInsurance, 0);
  });

  it('has only the regular report in a month without additional payments', () => {
    expect(
      form102Reports({ employer: employer(), month: '2026-01', payslips: [january] }).map(
        report => report.reportCode,
      ),
    ).toEqual(['01']);
  });
});

describe('run files', () => {
  const entries: RunWorker[] = [
    { worker: formWorker(), payslip: january, pensionSection14: true, trainingFundSection14: false },
    {
      worker: formWorker({
        id: SECOND_WORKER_ID,
        nationalId: validIsraeliId('23456789'),
        firstName: 'Avi',
        name: 'Avi Example',
        bankAccount: { bankNumber: null, branchNumber: null, accountNumber: null },
      }),
      payslip: calculateWorkerMonth(
        workerMonth({ workerId: SECOND_WORKER_ID, trainingFund: null }),
        emptyYtdState(2026),
      ),
      pensionSection14: true,
      trainingFundSection14: false,
    },
  ];
  const now = new Date('2026-02-05T10:00:00Z');

  it('builds the fund code of the uniform pension file', () => {
    expect(pensionFundCode(funds[0])).toBe(
      `${funds[0].managingCompanyId}000000000000512000000`,
    );
    expect(pensionFundCode({ ...funds[0], otsarId: '5'.repeat(30) })).toBe('5'.repeat(30));
    expect(pensionFundCode({ ...funds[0], otsarId: null })).toBeNull();
  });

  it('builds a valid pension file and Bituach Leumi sheet', () => {
    const pension = pensionFileData({
      employer: employer(),
      month: '2026-01',
      fund: funds[0],
      fundCode: pensionFundCode(funds[0])!,
      entries,
      now,
    });
    expect(() => validatePensionDepositFile(pension)).not.toThrow();
    expect(pension.deposits[0].employees.map(e => e.components.map(c => c.kind))).toEqual([
      ['employee', 'employer', 'severance'],
      ['employee', 'employer', 'severance'],
    ]);
    const bl = bituachLeumiFileData({ employer: employer(), month: '2026-01', entries });
    expect(() => validateBituachLeumiMonthly(bl)).not.toThrow();
  });

  it('produces every file it has the data for and says why it skipped the rest', async () => {
    const result = await buildRunFiles({
      employer: employer(),
      month: '2026-01',
      entries,
      funds,
      now,
    });
    expect(result.files.map(file => [file.kind, file.fundId])).toEqual([
      ['PENSION_UNIFORM_FILE', funds[0].id],
      ['PENSION_UNIFORM_FILE', funds[1].id],
      ['BITUACH_LEUMI_REPORT', null],
      ['FORM_102', null],
      ['MASAV', null],
    ]);
    expect(result.skipped).toEqual([
      {
        kind: 'MASAV',
        fundId: null,
        reason: expect.stringContaining('no bank account on file: Avi Example'),
      },
    ]);
    const masav = result.files.find(file => file.kind === 'MASAV')!;
    expect(masav.content.length).toBeGreaterThan(0);
  });

  it('skips the files that need employer settings when there are none', async () => {
    const result = await buildRunFiles({
      employer: employer({ settings: null }),
      month: '2026-01',
      entries,
      funds,
      now,
    });
    expect(result.files).toEqual([]);
    expect(result.skipped.map(file => file.kind)).toEqual([
      'PENSION_UNIFORM_FILE',
      'PENSION_UNIFORM_FILE',
      'BITUACH_LEUMI_REPORT',
      'FORM_102',
      'MASAV',
    ]);
  });
});

describe('small helpers', () => {
  it('normalizes phone numbers and picks the payment date', () => {
    expect(phoneDigits('+972 52-555-5555')).toBe('0525555555');
    expect(phoneDigits(null)).toBeNull();
    expect(defaultPaymentDate('2026-12', new Date('2026-12-20T10:00:00Z'))).toBe('2027-01-09');
    // a month whose deadline has passed is paid today
    expect(defaultPaymentDate('2026-01', new Date('2026-12-20T10:00:00Z'))).toBe('2026-12-20');
  });
});
