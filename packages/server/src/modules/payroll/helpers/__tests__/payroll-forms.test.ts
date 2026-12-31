import { describe, expect, it } from 'vitest';
import { getRules } from '@accounter/israeli-payroll';
import {
  FORM_126_LAYOUTS,
  form126EmployeeTotal,
  form126Totals,
  generateForm126File,
  validateBituachLeumiMonthly,
  validateForm101,
  validateForm102,
  validateForm106,
  validateForm126,
  validatePayslip,
  validatePensionDepositFile,
} from '@accounter/israeli-payroll-forms';
import { recordedFormMonths } from '../form106-salary-records.helper.js';
import { calculateWorkerMonth, emptyYtdState, type PayslipResult } from '../payroll-engine.js';
import {
  bituachLeumiFileData,
  buildRunFiles,
  defaultPaymentDate,
  form101FormData,
  form102FormData,
  form102Reports,
  form106FormData,
  form126File,
  form126FormData,
  payslipFormData,
  pensionFileData,
  pensionFundCode,
  phoneDigits,
  renderPayrollForm,
  type Form126Worker,
  type RunWorker,
} from '../payroll-forms.js';
import type { SalaryHistoryRow } from '../ytd-state.helper.js';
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

/** The salary record of a month another payroll system paid as `payslip` does. */
const rowOf = (payslip: PayslipResult): SalaryHistoryRow => ({
  month: payslip.month,
  base_salary: payslip.components.base,
  global_additional_hours: null,
  bonus: null,
  gift: null,
  recovery: null,
  vacation_takeout: null,
  travel_and_subsistence: null,
  tax_amount: payslip.incomeTax,
  social_security_amount_employee: payslip.nationalInsuranceEmployee,
  social_security_amount_employer: payslip.nationalInsuranceEmployer,
  health_payment_amount: payslip.healthInsurance,
  pension_employee_amount: payslip.pensionEmployee,
  pension_employee_percentage: 6,
  pension_employer_amount: payslip.pensionEmployer,
  pension_employer_percentage: 6.5,
  compensations_employer_amount: payslip.severance,
  training_fund_employee_amount: payslip.trainingFundEmployee,
  training_fund_employee_percentage: 2.5,
  training_fund_employer_amount: payslip.trainingFundEmployer,
  training_fund_employer_percentage: 7.5,
  zkufot: payslip.imputedIncome,
  vacation_days_balance: null,
  sickness_days_balance: null,
});

/** The recorded months of `year` that `byRun` leaves out. */
const recordedFrom = (year: readonly PayslipResult[], byRun: readonly PayslipResult[]) =>
  recordedFormMonths({
    year: 2026,
    rows: year.map(rowOf),
    payslips: byRun,
    startDate: '2024-01-01',
    creditPointsOfMonth: month => year.find(p => p.month === month)!.creditPoints,
  });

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

  it('names the months that the payslip makes up for, in Hebrew as the form is', () => {
    const notesOf = (payslip: PayslipResult) =>
      payslipFormData({ employer: employer(), worker: formWorker(), payslip }).notes ?? [];
    expect(notesOf({ ...january, month: '2026-08', lateMonths: ['2026-05', '2026-06'] })).toContain(
      'תלוש השכר הזה כולל השלמה עבור שכר 05/2026, 06/2026, שלא נכלל בחישוב תלוש השכר הסופי של חודש מאוחר יותר. מס ההכנסה וההטבות החייבות במס בו יכולים להיות שונים מבחודש רגיל.',
    );
    // most payslips make up for none, and older ones do not say
    for (const payslip of [january, { ...january, lateMonths: [] }]) {
      expect(notesOf(payslip).join()).not.toContain('השלמה');
    }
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
  it('fills Form 101 from the tax profile', () => {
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
      childrenNotInCustody: { bornInTaxYear: 1, age3: 1, age6To17: 1 },
      childrenWithDisabilities: { count: 1 },
      academicDegree: { kind: 'academic-degree', completionYear: 2020 },
      dischargedSoldier: { serviceStart: '2023-01-31', serviceEnd: '2025-01-31' },
    });
    // the names and ID numbers are not stored: the employee writes them
    expect(data.children).toEqual([
      { birthDate: '2026-02-01', inCustody: true, receivesChildAllowance: true },
      { birthDate: '2023-05-01', inCustody: true, receivesChildAllowance: true },
      { birthDate: '2015-05-01', inCustody: false, receivesChildAllowance: false },
    ]);
    expect(data.employee).toMatchObject({ maritalStatus: 'married', gender: 'male' });
    // section 5 is only for a spouse of retirement age, disabled or blind: the employee ticks it
    expect(data.exemptions.spouseWithoutIncome).toBeUndefined();
  });

  it('asks for the credit of a discharge whose length of service is missing, without its start', () => {
    const data = form101FormData({
      employer: employer(),
      worker: formWorker(),
      year: 2026,
      taxProfile: taxProfile({ dischargedSoldierRelease: '2025-06-30' }),
    });
    expect(() => validateForm101(data)).not.toThrow();
    expect(data.exemptions.dischargedSoldier).toEqual({ serviceEnd: '2025-06-30' });
  });

  it.each([
    { stored: 'CLALIT', healthFund: { member: true, name: 'כללית' } },
    { stored: 'NONE', healthFund: { member: false } },
    // free text, from before there was a list
    { stored: ' Maccabi ', healthFund: { member: true, name: 'מכבי' } },
    { stored: 'מאוחדת', healthFund: { member: true, name: 'מאוחדת' } },
    { stored: 'Example Fund', healthFund: { member: true, name: 'Example Fund' } },
    // not known: left for the employee, and not said to be none
    { stored: null, healthFund: undefined },
    { stored: ' ', healthFund: undefined },
  ])('reads the health fund $stored', ({ stored, healthFund }) => {
    const data = form101FormData({
      employer: employer(),
      worker: formWorker({ healthFund: stored }),
      year: 2026,
      taxProfile: taxProfile(),
    });
    expect(() => validateForm101(data)).not.toThrow();
    expect(data.employee.healthFund).toEqual(healthFund);
  });

  it('is only about the children who have not turned 19 in the tax year', () => {
    const child = (birthDate: string, inCustody: boolean) => ({
      birthDate,
      inCustody,
      receivesChildAllowance: false,
      disabled: true,
    });
    const formOf = (year: number) => {
      const data = form101FormData({
        employer: employer(),
        worker: formWorker(),
        year,
        taxProfile: taxProfile({
          soleParent: true,
          childMaintenancePercent: 40,
          children: [child('2007-12-31', true), child('2008-01-01', false)],
        }),
      });
      expect(() => validateForm101(data)).not.toThrow();
      return data;
    };
    const birthDates = (year: number) => formOf(year).children?.map(c => c.birthDate);

    // not born yet, born during the year, turns 18, turns 19
    expect(birthDates(2006)).toEqual([]);
    expect(birthDates(2007)).toEqual(['2007-12-31']);
    expect(birthDates(2025)).toEqual(['2007-12-31', '2008-01-01']);
    expect(birthDates(2026)).toEqual(['2008-01-01']);
    expect(birthDates(2027)).toEqual([]);

    // the requests of section ח count the same children
    expect(formOf(2025).exemptions).toMatchObject({
      childrenInCustody: { age18: 1 },
      childrenNotInCustody: { age6To17: 1 },
      soleParent: true,
      supportingChildrenNotInCustody: true,
      childrenWithDisabilities: { count: 2 },
    });
    expect(formOf(2026).exemptions).toEqual({
      israeliResident: true,
      supportingChildrenNotInCustody: true,
      childrenWithDisabilities: { count: 1 },
    });
    expect(formOf(2027).exemptions).toEqual({ israeliResident: true });
  });

  it('does not say that there are no children when there is no tax profile for the year', () => {
    const childrenWith = (profile: ReturnType<typeof taxProfile> | null) =>
      form101FormData({
        employer: employer(),
        worker: formWorker(),
        year: 2026,
        taxProfile: profile,
      }).children;
    expect(childrenWith(null)).toBeUndefined();
    expect(childrenWith(taxProfile())).toEqual([]);
  });

  it('gives 1 January as the start of work in the tax year to who started before it', () => {
    const startOfWork = (startDate: string) =>
      form101FormData({
        employer: employer(),
        worker: formWorker({ startDate }),
        year: 2027,
        taxProfile: null,
      }).incomeFromThisEmployer.startDate;
    expect(startOfWork('2024-03-15')).toBe('2027-01-01');
    expect(startOfWork('2026-12-31')).toBe('2027-01-01');
    expect(startOfWork('2027-01-01')).toBe('2027-01-01');
    expect(startOfWork('2027-03-15')).toBe('2027-03-15');
  });

  it('says which earlier year its facts are of, and only then', () => {
    const request = {
      employer: employer(),
      worker: formWorker(),
      year: 2027,
      taxProfile: taxProfile(),
    };
    const data = form101FormData({ ...request, factsFromYear: 2026 });
    expect(() => validateForm101(data)).not.toThrow();
    expect(data.factsFromYear).toBe(2026);
    expect(form101FormData(request)).not.toHaveProperty('factsFromYear');
  });

  it.each([
    ['PARTIAL_JOB', ['partial']],
    ['SCHOLARSHIP', ['scholarship']],
    ['PENSION', ['pension']],
    ['ALLOWANCE', ['pension']],
    // the form has no kind of these names: the employee ticks one
    ['OTHER_EMPLOYER', undefined],
    ['OTHER', undefined],
    [null, undefined],
  ])('makes the form of a worker whose other income is %s', async (otherIncomeKind, types) => {
    const request = {
      form: 'FORM_101',
      employer: employer(),
      worker: formWorker(),
      year: 2027,
      taxProfile: taxProfile({ hasOtherIncome: true, otherIncomeKind }),
    } as const;
    expect(form101FormData(request).otherIncome).toEqual({
      hasOtherIncome: true,
      ...(types ? { types } : {}),
      creditPointsAgainst: 'this-employer',
    });
    expect((await renderPayrollForm(request)).byteLength).toBeGreaterThan(0);
  });

  it('claims credit points in the other income when this is not the main employer', () => {
    const { otherIncome } = form101FormData({
      employer: employer(),
      worker: formWorker(),
      year: 2027,
      taxProfile: taxProfile({ hasOtherIncome: true, mainEmployer: false }),
    });
    expect(otherIncome).toEqual({ hasOtherIncome: true, creditPointsAgainst: 'other-income' });
  });

  it('says that there is no other income only when a profile says so', async () => {
    const request = { form: 'FORM_101', employer: employer(), worker: formWorker(), year: 2027 } as const;
    expect(form101FormData({ ...request, taxProfile: taxProfile() }).otherIncome).toEqual({
      hasOtherIncome: false,
    });
    expect(form101FormData({ ...request, taxProfile: null }).otherIncome).toEqual({});
    expect(
      (await renderPayrollForm({ ...request, taxProfile: null })).byteLength,
    ).toBeGreaterThan(0);
  });

  it.each([
    { who: 'a married father', gender: 'male', maritalStatus: 'MARRIED', allowance: true, section: 8 },
    { who: 'a married mother', gender: 'female', maritalStatus: 'MARRIED', allowance: false, section: 7 },
    { who: 'a single father without the allowance', gender: 'male', maritalStatus: 'SINGLE', allowance: false, section: 8 },
    { who: 'a divorced father with the allowance', gender: 'male', maritalStatus: 'DIVORCED', allowance: true, section: 7 },
    { who: 'a separated mother without the allowance', gender: 'female', maritalStatus: 'SEPARATED', allowance: false, section: 8 },
  ])('claims the child of $who in section $section', ({ gender, maritalStatus, allowance, section }) => {
    const { exemptions } = form101FormData({
      employer: employer(),
      worker: formWorker({ gender }),
      year: 2026,
      taxProfile: taxProfile({
        maritalStatus,
        children: [
          { birthDate: '2024-05-01', inCustody: true, receivesChildAllowance: allowance, disabled: false },
        ],
      }),
    });
    const counts = { age1To2: 1 };
    expect(exemptions.childrenInCustody).toEqual(section === 7 ? counts : undefined);
    expect(exemptions.childrenNotInCustody).toEqual(section === 8 ? counts : undefined);
  });

  it('claims a child who does not live with a married mother in section 8', () => {
    const { exemptions } = form101FormData({
      employer: employer(),
      worker: formWorker({ gender: 'female' }),
      year: 2026,
      taxProfile: taxProfile({
        children: [
          { birthDate: '2024-05-01', inCustody: true, receivesChildAllowance: true, disabled: false },
          { birthDate: '2016-05-01', inCustody: false, receivesChildAllowance: false, disabled: false },
        ],
      }),
    });
    expect(exemptions.childrenInCustody).toEqual({ age1To2: 1 });
    expect(exemptions.childrenNotInCustody).toEqual({ age6To17: 1 });
  });

  describe('requests about children', () => {
    const atHome = (birthDate: string, receivesChildAllowance = true) => ({
      birthDate,
      inCustody: true,
      receivesChildAllowance,
      disabled: false,
    });
    const elsewhere = (birthDate: string) => ({ ...atHome(birthDate, false), inCustody: false });
    const requestsOf = (
      profile: Parameters<typeof taxProfile>[0],
      { year = 2027, gender = 'male' } = {},
    ) => {
      const data = form101FormData({
        employer: employer(),
        worker: formWorker({ gender }),
        year,
        taxProfile: taxProfile(profile),
      });
      expect(() => validateForm101(data)).not.toThrow();
      return data.exemptions;
    };

    it.each(['male', 'female'])('claims the children at home of a sole parent (%s) twice', gender => {
      const requests = requestsOf(
        {
          maritalStatus: 'WIDOWED',
          soleParent: true,
          // both requests take a sole parent's child, whether or not there is a child allowance
          children: [atHome('2023-05-01'), atHome('2017-05-01', false), elsewhere('2020-05-01')],
        },
        { gender },
      );
      expect(requests).toEqual({
        israeliResident: true,
        childrenInCustody: { age4To5: 1, age6To17: 1 },
        childrenNotInCustody: { age4To5: 1, age6To17: 2 },
        soleParent: true,
      });
    });

    it('counts a child who turns 18 only in section 7, the one with a box for it', () => {
      const children = [atHome('2009-05-01')];
      const soleParent = { maritalStatus: 'WIDOWED', soleParent: true, children };
      expect(requestsOf(soleParent)).toEqual({
        israeliResident: true,
        childrenInCustody: { age18: 1 },
        soleParent: true,
      });
      // a married father claims in section 8, where the credit ended the year before
      expect(requestsOf({ children }, { year: 2026 })).toEqual({
        israeliResident: true,
        childrenNotInCustody: { age6To17: 1 },
      });
      expect(requestsOf({ children })).toEqual({ israeliResident: true });
      expect(requestsOf({ children }, { gender: 'female' })).toEqual({
        israeliResident: true,
        childrenInCustody: { age18: 1 },
      });
    });

    it('asks as a single parent only while a child under 19 is at home', () => {
      const singleParent = { maritalStatus: 'DIVORCED', singleParent: true };
      const requestsWith = (...children: ReturnType<typeof atHome>[]) =>
        requestsOf({ ...singleParent, children });
      expect(requestsWith(atHome('2009-05-01'))).toMatchObject({ singleParentFamily: true });
      expect(requestsWith(atHome('2008-05-01'))).not.toHaveProperty('singleParentFamily');
      expect(requestsWith(elsewhere('2020-05-01'))).not.toHaveProperty('singleParentFamily');
      expect(requestsWith()).not.toHaveProperty('singleParentFamily');
    });
  });

  it('asks for the credit of a new immigrant, and not of a returning resident', () => {
    const requestsOf = (profile: Parameters<typeof taxProfile>[0]) =>
      form101FormData({
        employer: employer(),
        worker: formWorker(),
        year: 2027,
        taxProfile: taxProfile(profile),
      }).exemptions;
    const since = '2026-03-01';
    expect(requestsOf({ newImmigrantSince: since })).toEqual({
      israeliResident: true,
      newImmigrant: { arrivalDate: since },
    });
    expect(requestsOf({ returningResidentSince: since })).toEqual({ israeliResident: true });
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
    const data = form106FormData({
      employer: employer(),
      worker: formWorker(),
      year: 2026,
      payslips,
      taxProfile: taxProfile({ combatReserveDaysPreviousYear: 45 }),
    });
    expect(() => validateForm106(data)).not.toThrow();
    expect(data.monthsWorked).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(data.deductions.reserveDaysPreviousYear).toBe(45);
    expect(data.deductions.incomeTaxWithheld).toBeCloseTo(
      payslips.reduce((sum, p) => sum + p.incomeTax, 0),
      2,
    );
  });

  it('refuses a Form 106 for a year without pay before anything else, and says why', async () => {
    const request = {
      form: 'FORM_106',
      worker: formWorker(),
      year: 2027,
      payslips: [],
      recordedMonths: [],
      taxProfile: null,
    } as const;
    for (const settings of [employer().settings, null]) {
      await expect(
        renderPayrollForm({ ...request, employer: employer({ settings }) }),
      ).rejects.toMatchObject({
        message: 'There is no Form 106 for 2027: no pay is recorded in that year.',
        extensions: { code: 'PAYROLL_FORM_INVALID' },
      });
    }
  });

  it.each([
    ['on the form of 2025, which has no such line', 2025, 45],
    // the profile counts combat duty only, so 0 is not "no reserve duty"
    ['when no combat duty is stated', 2026, 0],
    ['when they are not stated', 2026, null],
  ])('leaves out the reserve days of the year before %s', (_, year, days) => {
    const data = form106FormData({
      employer: employer(),
      worker: formWorker(),
      year,
      payslips,
      taxProfile: taxProfile({ combatReserveDaysPreviousYear: days }),
    });
    expect(data.deductions).not.toHaveProperty('reserveDaysPreviousYear');
  });

  it('gives the same Form 106 when some months come from salary records', () => {
    // a wage above the training fund ceiling, so part of the deposit is taxed
    const year = yearOfPayslips(12, { terms: { baseSalary: 20_000 } });
    const formOf = (byRun: readonly PayslipResult[]) =>
      form106FormData({
        employer: employer(),
        worker: formWorker(),
        year: 2026,
        payslips: byRun,
        recordedMonths: recordedFrom(year, byRun),
      });

    const fromRuns = formOf(year);
    expect(fromRuns.payments.trainingFundTaxableExcess).toBeGreaterThan(0);
    // no payroll run at all, and runs only in the middle of the year
    for (const form of [formOf([]), formOf(year.slice(3, 8))]) {
      expect(() => validateForm106(form)).not.toThrow();
      expect(form.monthsWorked).toEqual(fromRuns.monthsWorked);
      for (const part of ['payments', 'deductions', 'credits'] as const) {
        for (const [line, amount] of Object.entries(fromRuns[part] as Record<string, number>)) {
          expect((form[part] as Record<string, number>)[line], line).toBeCloseTo(amount, 2);
        }
      }
    }
  });

  it('builds a Form 126 with a record for every month', () => {
    const partYear = yearOfPayslips(3, { workerId: SECOND_WORKER_ID, startDate: '2026-01-01' });
    const data = form126FormData({
      employer: employer(),
      year: 2026,
      workers: [
        { worker: formWorker(), payslips, recordedMonths: [], taxProfile: taxProfile() },
        {
          worker: formWorker({ id: SECOND_WORKER_ID, nationalId: validIsraeliId('23456789') }),
          payslips: partYear,
          recordedMonths: [],
          taxProfile: taxProfile(),
        },
      ],
    });
    expect(() => validateForm126(data)).not.toThrow();
    expect(data.months).toHaveLength(12);
    expect(data.months[0].employees).toBe(2);
    expect(data.months[11].employees).toBe(1);
    expect(data.employees[1].monthsWorked).toEqual([1, 2, 3]);
  });

  /** Form 126 of one worker, whose months in `byRun` were paid by payroll runs and the rest not. */
  const form126Of = (
    year: readonly PayslipResult[],
    byRun: readonly PayslipResult[],
    overrides: Partial<Form126Worker> = {},
  ) =>
    form126FormData({
      employer: employer(),
      year: 2026,
      workers: [
        {
          worker: formWorker(),
          payslips: byRun,
          recordedMonths: recordedFrom(year, byRun),
          taxProfile: taxProfile(),
          ...overrides,
        },
      ],
    });

  it.each([
    ['below every ceiling', { terms: { baseSalary: 12_000 } }],
    ['with a taxed training fund deposit', { terms: { baseSalary: 20_000 } }],
    // above the Bituach Leumi ceiling too, with every kind of taxed deposit
    ['above the ceilings', { terms: { baseSalary: 50_000 } }],
    ['of a controlling shareholder', { controllingShareholder: true }],
    ['with a phone', { inputs: { benefitValues: [{ code: 'PHONE', value: 100, label: null }] } }],
  ])('is the same from payroll runs, salary records and a mix: %s', (_, overrides) => {
    const year = yearOfPayslips(12, overrides as Parameters<typeof workerMonth>[0]);
    const worker = formWorker({
      controllingShareholder: 'controllingShareholder' in overrides,
    });
    const fromRuns = form126Of(year, year, { worker });
    expect(fromRuns.months.every(month => month.employees === 1)).toBe(true);
    const file = generateForm126File(fromRuns);
    for (const byRun of [[], year.slice(0, 6), year.slice(6), year.slice(3, 8)]) {
      const form = form126Of(year, byRun, { worker });
      expect(form).toEqual(fromRuns);
      expect(generateForm126File(form)).toBe(file);
    }
  });

  it('includes a worker who has only salary records, next to one paid by payroll runs', () => {
    const second = yearOfPayslips(3, { workerId: SECOND_WORKER_ID });
    const data = form126FormData({
      employer: employer(),
      year: 2026,
      workers: [
        { worker: formWorker(), payslips, recordedMonths: [], taxProfile: taxProfile() },
        {
          worker: formWorker({ id: SECOND_WORKER_ID, nationalId: validIsraeliId('23456789') }),
          payslips: [],
          recordedMonths: recordedFrom(second, []),
          taxProfile: taxProfile(),
        },
      ],
    });
    expect(() => validateForm126(data)).not.toThrow();
    expect(data.employees[1].monthsWorked).toEqual([1, 2, 3]);
    expect(data.employees[1].amounts.incomeTaxWithheld).toBe(
      second.reduce((sum, p) => sum + p.incomeTax, 0),
    );
    expect(data.months.map(month => month.employees)).toEqual([
      2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1,
    ]);
    expect(data.months[0].totalWages).toBe(payslips[0].gross + second[0].gross);
  });

  it('puts each amount in the field the specification gives it', () => {
    const year = yearOfPayslips(12, { terms: { baseSalary: 50_000 } });
    const { employees, months } = form126Of(year, year);
    const { amounts } = employees[0];
    const sum = (pick: (payslip: PayslipResult) => number) =>
      year.reduce((total, payslip) => total + pick(payslip), 0);

    // 32 is the pension deposit alone; the taxed severance has a field of its own, 40א
    expect(amounts.pensionExcess).toBe(sum(p => p.engine.imputed.employerPension));
    expect(amounts.taxedSeveranceContribution).toBe(sum(p => p.engine.imputed.severance));
    expect(amounts.taxedSeveranceContribution).toBeGreaterThan(0);
    expect(form126EmployeeTotal(amounts)).toBe(sum(p => p.taxableIncome));

    // 126 stops at the Bituach Leumi ceiling, and 127 is what is above it
    const ceiling = getRules('2026-01').bituachLeumi.maxInsurable;
    expect(year[11].insurableIncome).toBeGreaterThan(ceiling);
    expect(amounts.nationalInsuranceIncome).toBe(
      sum(p => Math.min(p.insurableIncome, ceiling)),
    );
    expect(amounts.nationalInsuranceIncome! + amounts.aboveCeilingExemptPayments!).toBe(
      sum(p => p.insurableIncome),
    );

    // record 50, field 14: the employee's deductions and the employer's share
    expect(months[0].nationalInsuranceAndHealth).toBe(
      year[0].nationalInsuranceEmployee + year[0].healthInsurance + year[0].nationalInsuranceEmployer,
    );
  });

  it('counts a one-off payment in the months Bituach Leumi spreads it to', () => {
    const year = yearOfPayslips(11, { terms: { baseSalary: 45_000 } });
    year.push(
      calculateWorkerMonth(
        workerMonth({
          month: '2026-12' as never,
          terms: { baseSalary: 45_000 },
          inputs: {
            payItems: [{ code: 'BONUS', amount: 12_000, pensionable: false, taxable: true }],
          },
        }),
        year[10].ytd,
      ),
    );
    const bonusMonth = year[11].engine.bituachLeumi;
    expect(bonusMonth.attributions).toHaveLength(11);
    const { amounts } = form126Of(year, year).employees[0];
    // the bonus passes the ceiling in no month it is spread to
    expect(amounts.aboveCeilingExemptPayments).toBeUndefined();
    expect(amounts.nationalInsuranceIncome).toBeCloseTo(
      year.reduce((sum, p) => sum + p.insurableIncome, 0),
      1,
    );
  });

  it('gives the car a field of its own and leaves the other benefits in the regular payments', () => {
    const year = yearOfPayslips(1, {
      inputs: {
        benefitValues: [
          { code: 'CAR', value: 2000, label: null },
          { code: 'PHONE', value: 100, label: null },
        ],
      },
    });
    const fromRuns = form126Of(year, year).employees[0].amounts;
    expect(fromRuns.carBenefit).toBe(2000);
    expect(fromRuns.regularPayments).toBe(12_100);
    // a salary record keeps one total, so the car stays in field 26 and the total is the same
    const fromRecords = form126Of(year, []).employees[0].amounts;
    expect(fromRecords.carBenefit).toBeUndefined();
    expect(fromRecords.regularPayments).toBe(14_100);
    expect(form126EmployeeTotal(fromRecords)).toBe(form126EmployeeTotal(fromRuns));
  });

  it('takes the job type and the tax coordination from the tax profile', () => {
    const year = yearOfPayslips(2);
    const employeeOf = (profile: Form126Worker['taxProfile']) =>
      form126Of(year, [], { taxProfile: profile }).employees[0];
    expect(employeeOf(taxProfile())).toMatchObject({
      jobType: '01',
      taxCoordination: 'no',
      form101: 'electronic',
    });
    expect(
      employeeOf(
        taxProfile({
          mainEmployer: false,
          coordinationCertificates: [
            {
              validFrom: '2026-02-01',
              validTo: '2026-12-31',
              taxRate: 20,
              ceilingAmount: null,
              creditPointsHere: null,
            } as never,
          ],
        }),
      ),
    ).toMatchObject({ jobType: '02', taxCoordination: 'assessing-officer' });
    // nothing on file: the status of Form 101 is left empty
    expect(employeeOf(null)).not.toHaveProperty('form101');
  });

  it('leaves the surtax empty only when the year ends with a record that may include it', () => {
    const year = yearOfPayslips(12, { terms: { baseSalary: 80_000 } });
    const surtaxOf = (byRun: readonly PayslipResult[]) =>
      form126Of(year, byRun).employees[0].amounts.surtax;
    expect(surtaxOf(year)).toBeGreaterThan(0);
    expect(surtaxOf(year.slice(6))).toBe(surtaxOf(year));
    expect(surtaxOf([])).toBeUndefined();
    expect(surtaxOf(year.slice(0, 6))).toBeUndefined();
  });
});

describe('form126FormData for filing', () => {
  const ceilings = { terms: { baseSalary: 50_000 } };
  const year = yearOfPayslips(12, ceilings);
  const formOf = (
    entry: Partial<Form126Worker> = {},
    params: Partial<Parameters<typeof form126FormData>[0]> = {},
  ) =>
    form126FormData({
      employer: employer(),
      year: 2026,
      workers: [
        {
          worker: formWorker(),
          payslips: year,
          recordedMonths: [],
          taxProfile: taxProfile(),
          ...entry,
        },
      ],
      ...params,
    });
  const employeeOf = (entry: Partial<Form126Worker> = {}) => formOf(entry).employees[0];

  it('weights the credit points over the year', () => {
    expect(employeeOf().amounts.creditPoints).toBe(2.25);
    // nine months of 2.25 points
    expect(employeeOf({ payslips: year.slice(3) }).amounts.creditPoints).toBe(1.69);
  });

  it('charges all the imputed income as benefits, and states the one-off pay', () => {
    const { amounts } = employeeOf();
    const imputed = year.reduce((sum, p) => sum + p.imputedIncome, 0);
    expect(imputed).toBeGreaterThan(0);
    expect(amounts.allowances).toBeCloseTo(imputed, 2);
    expect(amounts).not.toHaveProperty('additionalWages');

    const bonus = calculateWorkerMonth(
      workerMonth({
        month: '2026-12' as never,
        ...ceilings,
        inputs: { payItems: [{ code: 'BONUS', amount: 5000, pensionable: false, taxable: true }] },
      }),
      year[10].ytd,
    );
    expect(employeeOf({ payslips: [...year.slice(0, 11), bonus] }).amounts.additionalWages).toBe(
      5000,
    );
    const [record] = recordedFormMonths({
      year: 2026,
      rows: [{ ...rowOf(year[0]), bonus: 1200, recovery: 300 }],
      payslips: [],
      startDate: '2024-01-01',
      creditPointsOfMonth: () => 2.25,
    });
    expect(employeeOf({ payslips: [], recordedMonths: [record] }).amounts.additionalWages).toBe(
      1500,
    );
  });

  it('reports the months with the imputed income, and the totals agree with the employees', () => {
    const second = yearOfPayslips(5, { workerId: SECOND_WORKER_ID, terms: { baseSalary: 23_456 } });
    const data = formOf({}, {
      workers: [
        { worker: formWorker(), payslips: year, recordedMonths: [], taxProfile: taxProfile() },
        {
          worker: formWorker({ id: SECOND_WORKER_ID, nationalId: validIsraeliId('23456789') }),
          payslips: second.slice(0, 2),
          // amounts with agorot, which payslips do not have
          recordedMonths: recordedFrom(second, second.slice(0, 2)).map(month => ({
            ...month,
            taxableSalary: month.taxableSalary + 0.4,
            incomeTax: month.incomeTax + 0.4,
          })),
          taxProfile: taxProfile(),
        },
      ],
    });
    expect(data.months[0].totalWages).toBe(year[0].taxableIncome + second[0].taxableIncome);
    expect(data.months[0].totalWages).toBeGreaterThan(year[0].gross + second[0].gross);
    const totals = form126Totals(data);
    expect(totals.form102Wages).toBe(totals.totalSalary);
    expect(totals.form102TaxWithheld).toBe(totals.incomeTaxWithheld);
  });

  it('gives the bracket that the pay of the months worked ends in', () => {
    const rateOf = (baseSalary: number, months = 12) =>
      employeeOf({ payslips: yearOfPayslips(months, { terms: { baseSalary } }) }).amounts
        .marginalRatePercent;
    expect(rateOf(6000)).toBe(10);
    expect(rateOf(50_000)).toBe(47);
    // half a year of the same salary is in the same bracket
    expect(rateOf(12_000, 6)).toBe(rateOf(12_000));
  });

  it('counts the pension funds that took deposits', () => {
    expect(employeeOf().amounts.pensionFundsCount).toBe(1);
    const moved = year.map((p, index) => (index < 9 ? p : { ...p, pensionFundId: 'another' }));
    expect(employeeOf({ payslips: moved }).amounts.pensionFundsCount).toBe(2);
    // a salary record without its fund
    const recordedMonths = recordedFrom(year, []);
    expect(employeeOf({ payslips: [], recordedMonths }).amounts.pensionFundsCount).toBe(1);
  });

  it('says whether this is the main employer for Bituach Leumi', () => {
    expect(employeeOf().nationalInsuranceEmployerType).toBe('main');
    const secondary = { taxProfile: taxProfile({ mainEmployer: false }) };
    const recordedMonths = recordedFrom(year, year.slice(0, 6));
    expect(
      employeeOf({ ...secondary, payslips: [], recordedMonths }).nationalInsuranceEmployerType,
    ).toBe('secondary');
    expect(
      employeeOf({ ...secondary, payslips: year.slice(0, 6), recordedMonths })
        .nationalInsuranceEmployerType,
    ).toBe('mixed');
  });

  it('says what the credit points are given for', () => {
    const child = {
      birthDate: '2022-05-01',
      inCustody: true,
      receivesChildAllowance: false,
      disabled: true,
    };
    const father = employeeOf({ taxProfile: taxProfile({ children: [child] }) });
    expect(father.creditFlags).toEqual({
      resident: true,
      womanHalfPoint: false,
      spouseHasIncome: true,
      singleParentFamily: false,
      childMaintenance: false,
      alimony: false,
      academicDegree: false,
      disabledRelative: true,
    });
    expect(father.jointHousehold).toBeUndefined();
    expect(father.children?.otherParent).toEqual({ age4To5: 1 });
    expect(father.children?.marriedWomanOrAllowanceRecipient).toBeUndefined();

    const mother = employeeOf({
      worker: formWorker({ gender: 'female', maritalStatus: 'DIVORCED' }),
      taxProfile: taxProfile({
        maritalStatus: 'DIVORCED',
        singleParent: true,
        children: [{ ...child, receivesChildAllowance: true, disabled: false }],
      }),
    });
    expect(mother.creditFlags).toMatchObject({
      womanHalfPoint: true,
      spouseHasIncome: false,
      singleParentFamily: true,
      disabledRelative: false,
    });
    expect(mother.jointHousehold).toBe(false);
    expect(mother.children?.marriedWomanOrAllowanceRecipient).toEqual({ age4To5: 1 });

    // an additional job gives no credit points
    const additionalJob = employeeOf({ taxProfile: taxProfile({ mainEmployer: false }) });
    expect(additionalJob).not.toHaveProperty('creditFlags');
    expect(employeeOf({ taxProfile: null }).creditFlags).toMatchObject({ resident: true });
  });

  it("counts a sole parent's children at home as the layout does, in two groups", () => {
    const child = {
      birthDate: '2022-05-01',
      inCustody: true,
      receivesChildAllowance: false,
      disabled: false,
    };
    const childrenOf = (
      maritalStatus: string,
      children: NonNullable<Form126Worker['taxProfile']>['children'],
    ) =>
      employeeOf({
        worker: formWorker({ maritalStatus }),
        taxProfile: taxProfile({ maritalStatus, soleParent: true, children }),
      }).children;

    // 80יג to 80יז count the children of one parent out of those in 80ב to 80ו
    const atHome = {
      marriedWomanOrAllowanceRecipient: { age4To5: 1 },
      soleParent: { age4To5: 1 },
    };
    expect(childrenOf('WIDOWED', [{ ...child, receivesChildAllowance: true }])).toEqual(atHome);
    // also without the child allowance on file, and for a father who married again
    expect(childrenOf('WIDOWED', [child])).toEqual(atHome);
    expect(childrenOf('MARRIED', [child])).toEqual(atHome);

    // a child who lives elsewhere is counted as any other parent's
    const elsewhere = { ...child, birthDate: '2015-05-01', inCustody: false };
    expect(childrenOf('WIDOWED', [child, elsewhere])).toEqual({
      ...atHome,
      otherParent: { age6To17: 1 },
    });
  });

  it.each([
    ['Example Street 2, Haifa 3100001', 'Example Street 2', 'Haifa', '3100001'],
    ['Example Street 2, Entrance B, Haifa, 31000', 'Example Street 2, Entrance B', 'Haifa', '31000'],
    ['Example Street 2, Haifa', 'Example Street 2', 'Haifa', undefined],
    ['Example Street 2', 'Example Street 2', undefined, undefined],
  ])('divides the address %s', (address, street, city, zipCode) => {
    expect(employeeOf({ worker: formWorker({ address }) }).address).toEqual({
      street,
      ...(city && { city }),
      ...(zipCode && { zipCode }),
    });
  });

  it('identifies the employer as both authorities do', () => {
    const { employer: reported, nationalInsuranceReport } = formOf();
    expect(reported).toMatchObject({
      address: { street: 'Example Street', houseNumber: '1', city: 'Tel Aviv', zipCode: '6100000' },
      phone: '035555555',
      preparerPhone: '035555555',
      incomeTaxFileNumber: validIsraeliId('51555555'),
      nationalInsuranceFileNumber: '91234567800',
      employerTaxStatus: 'exempt',
      legalStatus: 'company',
    });
    expect(nationalInsuranceReport).toEqual({ period: '3', reportingContract: '01' });
    const { settings } = employer();
    const other = formOf({}, {
      employer: employer({ settings: { ...settings!, nationalInsuranceFileNumber: '923456789' } }),
    });
    expect(other.employer.nationalInsuranceFileNumber).toBe('92345678900');
  });

  it('writes the report that was asked for, in code page 862', async () => {
    const field = (bytes: Uint8Array, name: string) => {
      const { start, length } = FORM_126_LAYOUTS[10].find(spec => spec.field === name)!;
      return Buffer.from(bytes).toString('latin1', start - 1, start - 1 + length);
    };
    const params = {
      employer: employer({ name: 'דוגמה' }),
      year: 2026,
      workers: [
        { worker: formWorker(), payslips: year, recordedMonths: [], taxProfile: taxProfile() },
      ],
    };
    const file = await form126File(params);
    expect(file).toMatchObject({ fileName: '12345678.026', mimeType: 'application/octet-stream' });
    expect(field(file.content, '23א')).toBe('03');
    // the name is right to left, so its first letter is the last byte of the field
    expect(field(file.content, '9').trimStart()).toBe('\x84\x8E\x82\x85\x83');
    for (const [report, correction, period] of [
      ['BITUACH_LEUMI_YEAR', false, '02'],
      ['BITUACH_LEUMI_YEAR', true, '22'],
      ['BITUACH_LEUMI_HALF_YEAR', false, '01'],
      ['ANNUAL', true, '23'],
    ] as const) {
      const { content } = await form126File({ ...params, report, correction });
      expect(field(content, '23א')).toBe(period);
    }
  });
});

describe('form102FormData', () => {
  it('states the wages with the imputed income, as Form 126 does', () => {
    const [payslip] = yearOfPayslips(1, { terms: { baseSalary: 20_000 } });
    const data = form102FormData({ employer: employer(), month: '2026-01', payslips: [payslip] });
    expect(payslip.taxableIncome).toBeGreaterThan(payslip.gross);
    expect(data.incomeTax?.totalWages).toBe(payslip.taxableIncome);
    expect(data.employer.nationalInsuranceFileNumber).toBe('91234567800');
  });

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
    { worker: formWorker(), payslip: january, section14: true, section14From: null },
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
      section14: true,
      section14From: null,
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
      fileSequence: 1,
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

  it('states in the pension file since when section 14 applies', () => {
    const [entry] = entries;
    const { startDate } = entry.worker;
    const section14Of = (
      section14: Pick<RunWorker, 'section14' | 'section14From'>,
      fund = funds[0],
    ): unknown => {
      const data = pensionFileData({
        employer: employer(),
        month: '2026-01',
        fund,
        fundCode: pensionFundCode(fund)!,
        entries: [{ ...entry, ...section14 }],
        fileSequence: 1,
        now,
      });
      expect(() => validatePensionDepositFile(data)).not.toThrow();
      const [employee] = data.deposits[0].employees;
      return [employee.section14, employee.section14Date];
    };

    expect(section14Of({ section14: false, section14From: null })).toEqual([
      'not-signed',
      undefined,
    ]);
    // no date, or the day the employment started: from the start
    expect(section14Of({ section14: true, section14From: null })).toEqual([
      'from-start',
      undefined,
    ]);
    expect(section14Of({ section14: true, section14From: startDate })).toEqual([
      'from-start',
      undefined,
    ]);
    expect(section14Of({ section14: true, section14From: '2026-01-31' })).toEqual([
      'from-date',
      '2026-01-31',
    ]);
    // the salary month is before section 14 starts
    expect(section14Of({ section14: true, section14From: '2026-02-01' })).toEqual([
      'not-signed',
      undefined,
    ]);
    // a training fund holds no severance pay
    expect(section14Of({ section14: true, section14From: '2026-01-01' }, funds[1])).toEqual([
      'not-signed',
      undefined,
    ]);
  });

  it('states how a fund was paid in its pension file', () => {
    const fileOf = (
      params: Partial<Parameters<typeof pensionFileData>[0]> = {},
    ): ReturnType<typeof pensionFileData> => {
      const data = pensionFileData({
        employer: employer(),
        month: '2026-01',
        fund: funds[0],
        fundCode: pensionFundCode(funds[0])!,
        entries,
        fileSequence: 2,
        now,
        ...params,
      });
      expect(() => validatePensionDepositFile(data)).not.toThrow();
      return data;
    };
    const paid = fileOf({ payment: { date: '2026-02-08', reference: '700100200' } });
    expect(paid.deposits[0]).toMatchObject({
      paymentMethod: 'masav',
      valueDate: '2026-02-08',
      transferReference: '700100200',
    });
    expect(paid.fileSequence).toBe(2);

    // not paid yet: the last day to pay, and a reference of the employer, the fund and that day
    const notPaid = fileOf().deposits[0];
    expect(notPaid.valueDate).toBe('2026-02-15');
    expect(notPaid.transferReference).toBe(
      `0${employer().companyId}${pensionFundCode(funds[0])!.slice(20, 24)}260215`,
    );
    expect(fileOf({ payment: { date: '2026-02-08' } }).deposits[0].transferReference).toMatch(
      /260208$/,
    );

    const { settings } = employer();
    const withoutMasav = employer({ settings: { ...settings!, masavInstitutionCode: null } });
    expect(fileOf({ employer: withoutMasav }).deposits[0].paymentMethod).toBe('bank-transfer');

    // the clock of the employer, two hours ahead of UTC in winter
    expect(fileOf({ now: new Date('2026-02-08T22:30:15Z') }).createdAt).toBe('2026-02-09T00:30:15');
  });

  it('gives the pension files of a run different names, and each the payment of its fund', async () => {
    const { files } = await buildRunFiles({
      employer: employer(),
      month: '2026-01',
      entries,
      funds,
      fundPayment: fundId => ({ reference: fundId === funds[0].id ? '111111' : '222222' }),
      now,
    });
    const pensionFiles = files.filter(file => file.kind === 'PENSION_UNIFORM_FILE');
    expect(new Set(pensionFiles.map(file => file.fileName)).size).toBe(2);
    const [first, second] = pensionFiles.map(file => Buffer.from(file.content).toString());
    expect(first).toContain('111111');
    expect(first).not.toContain('222222');
    expect(second).toContain('222222');
  });

  it('says what to fill in before a pension file can be produced', async () => {
    const reasonFor = async (
      params: Partial<Parameters<typeof buildRunFiles>[0]>,
    ): Promise<string | undefined> => {
      const { skipped } = await buildRunFiles({
        employer: employer(),
        month: '2026-01',
        entries,
        funds,
        now,
        ...params,
      });
      return skipped.find(({ kind }) => kind === 'PENSION_UNIFORM_FILE')?.reason;
    };
    expect(await reasonFor({})).toBeUndefined();

    const settings = employer().settings!;
    expect(
      await reasonFor({
        employer: employer({
          settings: { ...settings, contact: { ...settings.contact, mobile: null } },
        }),
      }),
    ).toBe(
      'The pension files need the contact person (name, phone, mobile and email) and the bank account of the payroll settings',
    );
    expect(
      await reasonFor({
        entries: entries.map((entry, index) =>
          index === 0 ? { ...entry, worker: { ...entry.worker, email: null } } : entry,
        ),
      }),
    ).toMatch(new RegExp(`on the worker page of ${entries[0].worker.name}$`));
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
