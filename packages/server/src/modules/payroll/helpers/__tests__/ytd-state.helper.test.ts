import { describe, expect, it } from 'vitest';
import type { YearMonth } from '../month.helper.js';
import {
  calculateWorkerMonth,
  emptyYtdState,
  entitledCreditPoints,
  type EngineWorkerMonth,
  type PayslipResult,
} from '../payroll-engine.js';
import {
  buildYtdState,
  countedMonthsOf,
  lateMonthsOfYear,
  missingMonthsOfYear,
  monthsLeftOutBy,
  type SalaryHistoryRow,
  type StoredHistory,
  type StoredPayslip,
} from '../ytd-state.helper.js';
import { taxProfile, workerMonth } from './payroll-fixtures.js';

function salaryRow(month: string, overrides: Partial<SalaryHistoryRow> = {}): SalaryHistoryRow {
  return {
    month,
    base_salary: '10000',
    global_additional_hours: null,
    bonus: null,
    gift: null,
    recovery: null,
    vacation_takeout: null,
    travel_and_subsistence: '300',
    tax_amount: '900',
    social_security_amount_employee: '350',
    social_security_amount_employer: '480',
    health_payment_amount: '310',
    pension_employee_amount: '600',
    pension_employer_amount: '650',
    compensations_employer_amount: '833',
    training_fund_employee_amount: null,
    training_fund_employer_amount: null,
    zkufot: null,
    vacation_days_balance: '12',
    sickness_days_balance: '18',
    ...overrides,
  };
}

const BONUS: Partial<EngineWorkerMonth['inputs']> = {
  payItems: [{ code: 'BONUS', amount: 20_000, pensionable: false, taxable: true }],
};

type Stored = Partial<Pick<StoredHistory, 'payslips' | 'salaryRows'>>;

/** What is stored of a worker when a month of theirs is calculated. */
const historyOf = (
  worker: EngineWorkerMonth,
  { payslips = [], salaryRows = [] }: Stored,
): StoredHistory => ({
  month: worker.month,
  payslips,
  salaryRows,
  context: {
    startDate: worker.startDate,
    creditPointsOfMonth: month => entitledCreditPoints(worker, month),
  },
});

const calculate = (worker: EngineWorkerMonth, stored: Stored = {}): PayslipResult =>
  calculateWorkerMonth(worker, buildYtdState(historyOf(worker, stored)));

/** Finalizes months in the order given, each calculated from what is stored by then. */
function finalize(...workers: EngineWorkerMonth[]): PayslipResult[] {
  const payslips: PayslipResult[] = [];
  for (const worker of workers) {
    payslips.push(calculate(worker, { payslips }));
  }
  return payslips;
}

/** A payslip as it was stored before the year-to-date amounts listed the months they count. */
function withoutList(payslip: PayslipResult): StoredPayslip {
  const { countedMonths: _countedMonths, ...ytd } = payslip.ytd;
  return { ...payslip, ytd };
}

describe('buildYtdState', () => {
  it('adds the ledger gross and every deduction of a salary row', () => {
    const state = buildYtdState({
      month: '2026-02',
      payslips: [],
      salaryRows: [salaryRow('2026-01', { zkufot: '250' })],
    });
    expect(state.gross).toBe(10_300);
    expect(state.taxableIncome).toBe(10_550);
    expect(state.imputedIncome).toBe(250);
    expect(state.insurableIncome).toBe(10_550);
    expect(state.incomeTax).toBe(900);
    expect(state.nationalInsurance).toBe(350);
    expect(state.employerNationalInsurance).toBe(480);
    expect(state.health).toBe(310);
    expect(state.pensionEmployee).toBe(600);
    expect(state.severance).toBe(833);
    expect(state.payslips).toBe(1);
    expect(state.countedMonths).toEqual(['2026-01']);
    expect(state.blRecentMonths).toEqual([{ month: '2026-01', insurableIncome: 10_550 }]);
    expect(state.lastMonth).toBe('2026-01');
    expect(state.source).toBe('SALARY_RECORDS');
  });
  it('starts a tax year empty, keeping the earlier months for Bituach Leumi spreading', () => {
    const state = buildYtdState({
      month: '2026-01',
      payslips: [],
      salaryRows: [salaryRow('2025-12'), salaryRow('2024-12')],
    });
    expect(state).toEqual({
      ...emptyYtdState(2026),
      blRecentMonths: [{ month: '2025-12', insurableIncome: 10_300 }],
      vacationBalance: 12,
      sickBalance: 18,
    });
  });

  it('counts the credit points an imported month applied, so they are not caught up', () => {
    const state = buildYtdState({
      month: '2026-03',
      payslips: [],
      salaryRows: [salaryRow('2026-01'), salaryRow('2026-02')],
      context: { startDate: '2020-01-01', creditPointsOfMonth: () => 2.25 },
    });
    expect(state.creditPointsApplied).toBe(4.5);
    expect(state.personalCredit).toBeGreaterThan(0);
  });

  it('derives the pension wage from the deposit and its rate', () => {
    const state = buildYtdState({
      month: '2026-02',
      payslips: [],
      salaryRows: [salaryRow('2026-01', { pension_employee_percentage: '6' })],
    });
    expect(state.pensionableWage).toBe(10_000);
  });

  it('carries a payslip of the previous tax year into the new one for balances and spreading', () => {
    const december = calculateWorkerMonth(workerMonth({ month: '2025-12' }), {
      ...emptyYtdState(2025),
      vacationBalance: 9,
      sickBalance: 20,
    });
    const state = buildYtdState({
      month: '2026-02',
      payslips: [december],
      salaryRows: [salaryRow('2026-01')],
    });
    expect(state.taxYear).toBe(2026);
    expect(state.gross).toBe(10_300);
    expect(state.countedMonths).toEqual(['2026-01']);
    expect(state.blRecentMonths.map(record => record.month)).toEqual(['2025-12', '2026-01']);
    expect(state.vacationBalance).toBe(12);
  });

  it('sums the salary records of earlier months of the same year only', () => {
    const state = buildYtdState({
      month: '2026-04',
      payslips: [],
      salaryRows: [
        salaryRow('2025-12'),
        salaryRow('2026-02'),
        salaryRow('2026-01'),
        salaryRow('2026-03'),
        salaryRow('2026-04'),
        salaryRow('2026-05'),
      ],
    });
    expect(state.payslips).toBe(3);
    expect(state.gross).toBe(30_900);
    expect(state.incomeTax).toBe(2700);
    expect(state.lastMonth).toBe('2026-03');
    expect(state.source).toBe('SALARY_RECORDS');
  });

  it('continues from the latest finalized payslip and adds the salary records after it', () => {
    const [january, february] = finalize(
      workerMonth({ month: '2026-01' }),
      workerMonth({ month: '2026-02' }),
    );
    const [december] = finalize(workerMonth({ month: '2025-12' }));
    const state = buildYtdState({
      month: '2026-05',
      payslips: [february, january, december],
      salaryRows: [
        // written when the payslips were finalized: the payslips count
        salaryRow('2026-01'),
        salaryRow('2026-02'),
        // after them
        salaryRow('2026-03'),
        salaryRow('2026-04'),
      ],
    });
    expect(state.payslips).toBe(4);
    expect(state.countedMonths).toEqual(['2026-01', '2026-02', '2026-03', '2026-04']);
    expect(state.gross).toBe(24_000 + 20_600);
    expect(state.incomeTax).toBe(january.incomeTax + february.incomeTax + 1800);
    expect(state.taxYear).toBe(2026);
    expect(state.lastMonth).toBe('2026-04');
    expect(state.source).toBe('MIXED');
  });

  it('is what the payslip says when it counts every stored month', () => {
    const payslips = finalize(
      workerMonth({ month: '2026-01' }),
      workerMonth({ month: '2026-02', inputs: BONUS }),
    );
    const state = buildYtdState({
      month: '2026-03',
      payslips,
      salaryRows: [salaryRow('2026-01'), salaryRow('2026-02')],
    });
    expect(state).toEqual({
      ...payslips[1].ytd,
      source: 'PAYSLIPS',
      // the balances are those of the salary records
      vacationBalance: 12,
      sickBalance: 18,
    });
  });
});

describe('buildYtdState leave balances', () => {
  /** An imported month: days taken, no balance. */
  const imported = (month: string, taken: string) =>
    salaryRow(month, {
      vacation_days_balance: null,
      sickness_days_balance: null,
      vacation_days_taken: taken,
      sickness_days_taken: '0',
      job_percentage: '100',
    });

  it('does not read an imported month with no leave taken as a balance of 0', () => {
    const rows = [imported('2026-01', '0'), imported('2026-02', '0')];
    const state = buildYtdState({
      month: '2026-03',
      payslips: [],
      salaryRows: rows,
      context: {
        startDate: '2020-01-01',
        leave: {
          rows,
          openings: [{ as_of_month: '2025-12', vacation_days: '10', sickness_days: '30' }],
        },
      },
    });
    // 10 + two months of the seventh seniority year (15 working days a year), none taken
    expect(state.vacationBalance).toBeCloseTo(12.5, 4);
    expect(state.sickBalance).toBe(33);
  });

  it('leaves the balance unknown when imported history does not reach the start of work', () => {
    const rows = [imported('2026-01', '0')];
    const state = buildYtdState({
      month: '2026-02',
      payslips: [],
      salaryRows: rows,
      context: { startDate: '2020-01-01', leave: { rows, openings: [] } },
    });
    expect(state.vacationBalance).toBeNull();
    expect(state.sickBalance).toBeNull();
  });

  it('walks the whole history from the start of work, beyond the 11 months of the tax state', () => {
    const rows = [
      ...Array.from({ length: 12 }, (_, i) =>
        imported(`2024-${String(i + 1).padStart(2, '0')}`, i === 5 ? '2' : '0'),
      ),
      imported('2025-01', '0'),
    ];
    const state = buildYtdState({
      month: '2025-02',
      payslips: [],
      salaryRows: rows.slice(-11),
      context: { startDate: '2024-01-01', leave: { rows, openings: [] } },
    });
    expect(state.vacationBalance).toBeCloseTo(13 - 2, 2);
    expect(state.sickBalance).toBe(19.5);
  });

  it('continues from a payroll-engine month into later imported months', () => {
    const rows = [
      salaryRow('2026-01', {
        vacation_days_balance: '7',
        vacation_days_accrued: '1',
        vacation_days_taken: '0',
        sickness_days_balance: '18',
      }),
      imported('2026-02', '1'),
    ];
    const state = buildYtdState({
      month: '2026-03',
      payslips: [],
      salaryRows: rows,
      context: { startDate: '2024-01-01', leave: { rows, openings: [] } },
    });
    expect(state.vacationBalance).toBeCloseTo(7 + 1 - 1, 2);
    expect(state.sickBalance).toBe(19.5);
  });
});

describe('missingMonthsOfYear', () => {
  const missing = (
    month: `${number}-${number}`,
    startDate: string,
    { payslips = [] as string[], records = [] as string[] } = {},
  ) =>
    missingMonthsOfYear({
      month,
      payslips: payslips.map(stored =>
        calculate(workerMonth({ month: stored as YearMonth, startDate })),
      ),
      salaryRows: records.map(stored => salaryRow(stored)),
      context: { startDate },
    });

  it('names every earlier month of the tax year with neither a payslip nor a salary record', () => {
    expect(
      missing('2026-06', '2020-01-01', {
        payslips: ['2026-01', '2026-04'],
        records: ['2025-12', '2026-02', '2026-06', '2026-07'],
      }),
    ).toEqual(['2026-03', '2026-05']);
    expect(missing('2026-04', '2020-01-01')).toEqual(['2026-01', '2026-02', '2026-03']);
  });

  it('starts from the month the worker started in', () => {
    expect(missing('2026-06', '2026-04-20')).toEqual(['2026-04', '2026-05']);
    expect(missing('2026-06', '2026-04-20', { records: ['2026-04', '2026-05'] })).toEqual([]);
    expect(missing('2026-06', '2026-06-01')).toEqual([]);
  });

  it('is empty in January, whatever the year before has', () => {
    expect(missing('2026-01', '2020-01-01')).toEqual([]);
  });
});

describe('countedMonthsOf', () => {
  const months = (from: number, to: number) =>
    Array.from(
      { length: to - from + 1 },
      (_, index) => `2026-${String(from + index).padStart(2, '0')}` as YearMonth,
    );
  /** What a payslip counts by its list, and without one: as it was stored before there was a list. */
  const counted = (payslips: PayslipResult[]) => {
    const byList = payslips.map(payslip => countedMonthsOf(payslip));
    expect(payslips.map(payslip => countedMonthsOf(withoutList(payslip)))).toEqual(byList);
    return byList;
  };

  it('is every month until a payslip, in each month of a year in order', () => {
    const year = finalize(...months(1, 12).map(month => workerMonth({ month })));
    expect(counted(year)).toEqual(year.map((_, index) => months(1, index + 1)));
  });

  it('leaves out a month that was not stored when the payslip was calculated', () => {
    const [february, april, may] = finalize(
      workerMonth({ month: '2026-02' }),
      workerMonth({ month: '2026-04' }),
      workerMonth({ month: '2026-05' }),
    );
    expect(counted([february, april, may])).toEqual([
      ['2026-02'],
      ['2026-02', '2026-04'],
      ['2026-02', '2026-04', '2026-05'],
    ]);
    expect(monthsLeftOutBy(may, '2020-01-01')).toEqual(['2026-01', '2026-03']);
    expect(monthsLeftOutBy(may, '2026-02-15')).toEqual(['2026-03']);
    expect(monthsLeftOutBy(february, '2026-02-15')).toEqual([]);
  });

  it('does not take months that a bonus was spread over without a record for counted ones', () => {
    const payslips = finalize(
      workerMonth({ month: '2026-05', inputs: BONUS }),
      workerMonth({ month: '2026-06' }),
    );
    expect(payslips[0].ytd.blRecentMonths.length).toBeGreaterThan(1);
    expect(counted(payslips)).toEqual([['2026-05'], ['2026-05', '2026-06']]);
  });
});

/**
 * Made-up workers who started in June. July is finalized before June is stored, so its payslip
 * leaves June out for good, and the next one makes up for it.
 */
describe('a month stored after a later one was finalized', () => {
  type Facts = Parameters<typeof workerMonth>[0] & object;
  const JUNE = '2026-06';
  const JULY = '2026-07';
  const AUGUST = '2026-08';
  const SEPTEMBER = '2026-09';
  const startedInJune = (month: YearMonth, facts: Facts = {}) =>
    workerMonth({ ...facts, month, startDate: '2026-06-01' });
  const alpha = (month: YearMonth, facts: Facts = {}) =>
    startedInJune(month, { trainingFund: null, terms: { baseSalary: 15_000 }, ...facts });
  const bravo = (month: YearMonth) => startedInJune(month, { terms: { baseSalary: 24_000 } });

  const byMonth = (payslips: PayslipResult[]) =>
    payslips.toSorted((a, b) => a.month.localeCompare(b.month));
  /** The same months twice: every one stored in time, and June only after July was finalized. */
  const both = (worker: (month: YearMonth) => EngineWorkerMonth) => ({
    inTime: finalize(worker(JUNE), worker(JULY), worker(AUGUST), worker(SEPTEMBER)),
    late: byMonth(finalize(worker(JULY), worker(JUNE), worker(AUGUST), worker(SEPTEMBER))),
  });

  /**
   * The amounts of the tax year after a payslip, to the agora. Bituach Leumi is not among them: it
   * is each month's own, so what was reported for a month stays, and a benefit is insured in the
   * month it is taxed in.
   */
  function yearSoFar({ ytd }: PayslipResult) {
    const {
      nationalInsurance: _nationalInsurance,
      health: _health,
      employerNationalInsurance: _employerNationalInsurance,
      blRecentMonths: _blRecentMonths,
      vacationBalance: _vacationBalance,
      sickBalance: _sickBalance,
      source: _source,
      ...amounts
    } = ytd;
    return JSON.parse(JSON.stringify(amounts), (_key, value) =>
      typeof value === 'number' ? Math.round(value * 100) / 100 : value,
    );
  }

  it('has its income tax and credit points made up for by the next payslip', () => {
    const { inTime, late } = both(alpha);
    const tax = (payslips: PayslipResult[]) => payslips.map(payslip => payslip.incomeTax);
    expect(tax(inTime)).toEqual([1333, 1335, 1333, 1334]);
    // July has the tax brackets and credit points of two months for the income of one
    expect(tax(late)).toEqual([1333, 135, 2533, 1334]);
    expect(late.map(payslip => payslip.creditPoints)).toEqual([2.25, 4.5, 2.25, 2.25]);
    expect(late.slice(2).map(yearSoFar)).toEqual(inTime.slice(2).map(yearSoFar));
    // with nothing but a salary, Bituach Leumi is the same as well
    expect(late[3].ytd).toMatchObject({
      nationalInsurance: inTime[3].ytd.nationalInsurance,
      health: inTime[3].ytd.health,
      blRecentMonths: inTime[3].ytd.blRecentMonths,
    });
    // and September pays what it does in a year in order
    expect(late.map(payslip => payslip.netToPay)).toEqual([11_550, 12_748, 10_350, 11_549]);
    expect(late[3].netToPay).toBe(inTime[3].netToPay);
  });

  it.each([
    ['the training fund', bravo, 'trainingFund', [622, 621, 622, 621], [622, 0, 1243, 621]],
    [
      'the pension',
      (month: YearMonth) => alpha(month, { terms: { baseSalary: 40_000 } }),
      'employerPension',
      [18, 19, 18, 18],
      [18, 0, 37, 18],
    ],
  ] as const)(
    'has its deposits above the ceiling of %s taxed by the next payslip',
    (_, worker, kind, taxedInTime, taxedLate) => {
      const { inTime, late } = both(worker);
      const taxed = (payslips: PayslipResult[]) =>
        payslips.map(payslip => payslip.engine.imputed[kind]);
      expect(taxed(inTime)).toEqual(taxedInTime);
      expect(taxed(late)).toEqual(taxedLate);
      expect(late.slice(2).map(yearSoFar)).toEqual(inTime.slice(2).map(yearSoFar));
    },
  );

  it('is one that a later bonus is spread over', () => {
    const worker = (month: YearMonth) => alpha(month, month === AUGUST ? { inputs: BONUS } : {});
    const { inTime, late } = both(worker);
    const spread = ({ engine }: PayslipResult) => engine.bituachLeumi.attributions;
    expect(spread(inTime[2]).map(share => share.month)).toContain(JUNE);
    expect(spread(late[2])).toEqual(spread(inTime[2]));
    expect(late[2].engine.bituachLeumi).toEqual(inTime[2].engine.bituachLeumi);
    expect(yearSoFar(late[2])).toEqual(yearSoFar(inTime[2]));
  });

  it('is counted once, by the payslip that names it', () => {
    const [july, june] = finalize(alpha(JULY), alpha(JUNE));
    const august = historyOf(alpha(AUGUST), { payslips: [july, june] });
    expect(lateMonthsOfYear(august)).toEqual([JUNE]);
    const payslips = [july, june, calculate(alpha(AUGUST), august)];
    expect(lateMonthsOfYear(historyOf(alpha(SEPTEMBER), { payslips }))).toEqual([]);
    // nothing is late in a year stored in order, or before anything is finalized
    const inOrder = finalize(alpha(JUNE), alpha(JULY));
    expect(lateMonthsOfYear(historyOf(alpha(AUGUST), { payslips: inOrder }))).toEqual([]);
    expect(lateMonthsOfYear(historyOf(alpha(JULY), { payslips: [june] }))).toEqual([]);
  });

  it('is made up for when July was stored without the list of the months it counts', () => {
    const { inTime } = both(bravo);
    const [july, june] = finalize(bravo(JULY), bravo(JUNE));
    const stored = { payslips: [july, june].map(withoutList) };
    expect(lateMonthsOfYear(historyOf(bravo(AUGUST), stored))).toEqual([JUNE]);
    expect(yearSoFar(calculate(bravo(AUGUST), stored))).toEqual(yearSoFar(inTime[2]));
  });

  describe('without pay, as in unpaid leave', () => {
    const unpaidJune = (facts: Facts = {}) =>
      alpha(JUNE, { ...facts, terms: { baseSalary: 0 } });

    it.each([
      ['a regular August', {}],
      ['an August with a bonus', { inputs: BONUS }],
    ])('changes nothing in %s', (_, facts) => {
      const [july, june] = finalize(alpha(JULY), unpaidJune());
      const august = alpha(AUGUST, facts);
      const { ytd, engine, ...withJune } = calculate(august, { payslips: [july, june] });
      const {
        ytd: ytdWithout,
        engine: engineWithout,
        ...withoutJune
      } = calculate(august, { payslips: [july] });
      expect(withJune).toEqual(withoutJune);
      expect(engine.bituachLeumi).toEqual(engineWithout.bituachLeumi);
      expect(lateMonthsOfYear(historyOf(august, { payslips: [july, june] }))).toEqual([]);
      // it is only one more month that the amounts count
      expect(ytd.countedMonths).toEqual([JUNE, JULY, AUGUST]);
      expect({ ...ytd, countedMonths: [], blRecentMonths: [], payslips: 0 }).toEqual({
        ...ytdWithout,
        countedMonths: [],
        blRecentMonths: [],
        payslips: 0,
      });
    });

    it('adds its credit points when they are set for each month, as it does in time', () => {
      // points set by the tax authority have no catch-up, so July took only its own
      const facts = { taxProfile: taxProfile({ authorityCreditPoints: 2.25 }) };
      const inTime = finalize(unpaidJune(facts), alpha(JULY, facts), alpha(AUGUST, facts));
      const [july, june] = finalize(alpha(JULY, facts), unpaidJune(facts));
      const stored = { payslips: [july, june] };
      expect(july.creditPoints).toBe(2.25);
      expect(yearSoFar(calculate(alpha(AUGUST, facts), stored))).toEqual(yearSoFar(inTime[2]));
      expect(lateMonthsOfYear(historyOf(alpha(AUGUST, facts), stored))).toEqual([JUNE]);
    });
  });

  it('is only in the Bituach Leumi history of the next tax year', () => {
    const [november, october] = finalize(alpha('2026-11'), alpha('2026-10'));
    const january = historyOf(alpha('2027-01'), { payslips: [november, october] });
    expect(lateMonthsOfYear(january)).toEqual([]);
    const state = buildYtdState(january);
    expect(state).toMatchObject({ taxYear: 2027, payslips: 0, gross: 0, countedMonths: [] });
    expect(state.blRecentMonths.map(record => record.month)).toEqual(['2026-10', '2026-11']);
  });

  describe('of a year with every kind of month', () => {
    const facts: Record<string, Facts> = {
      [JUNE]: { terms: { baseSalary: 36_000 } },
      // pay of another employer, with the tax withheld from it
      [JULY]: {
        terms: { baseSalary: 9_000 },
        inputs: { otherEmployerSalary: 4_000, otherEmployerTax: 400 },
      },
      [AUGUST]: { terms: { baseSalary: 24_000 } },
      [SEPTEMBER]: { terms: { baseSalary: 60_000 } },
    };
    const worker = (month: YearMonth) => startedInJune(month, facts[month]);
    const months = [JUNE, JULY, AUGUST, SEPTEMBER] as const;
    const october = startedInJune('2026-10', { terms: { baseSalary: 24_000 } });
    const inTime = finalize(...months.map(worker));

    /** A payslip's month as a record imported from another payroll system. */
    const recordOf = ({ month }: { month: string }): SalaryHistoryRow => {
      const payslip = inTime.find(each => each.month === month)!;
      return salaryRow(month, {
        base_salary: payslip.gross,
        travel_and_subsistence: null,
        tax_amount: payslip.incomeTax,
        social_security_amount_employee: payslip.nationalInsuranceEmployee,
        social_security_amount_employer: payslip.nationalInsuranceEmployer,
        health_payment_amount: payslip.healthInsurance,
        pension_employee_amount: payslip.pensionEmployee,
        pension_employee_percentage: 6,
        pension_employer_amount: payslip.pensionEmployer,
        compensations_employer_amount: payslip.severance,
        training_fund_employee_amount: payslip.trainingFundEmployee,
        training_fund_employer_amount: payslip.trainingFundEmployer,
        training_fund_employer_percentage: 7.5,
        zkufot: payslip.imputedIncome,
      });
    };

    /** Stores the months in an order, some of them as salary records, and then October. */
    function octoberAfter(order: readonly YearMonth[], records: readonly YearMonth[] = []) {
      const payslips: PayslipResult[] = [];
      const salaryRows: SalaryHistoryRow[] = [];
      for (const month of order) {
        if (records.includes(month)) {
          salaryRows.push(recordOf({ month }));
        } else {
          payslips.push(calculate(worker(month), { payslips, salaryRows }));
        }
      }
      return calculate(october, { payslips, salaryRows });
    }

    const orders = (rest: readonly YearMonth[]): YearMonth[][] =>
      rest.length
        ? rest.flatMap(first =>
            orders(rest.filter(month => month !== first)).map(order => [first, ...order]),
          )
        : [[]];

    it.each([
      ['payslips', []],
      ['payslips and salary records', [JUNE, AUGUST]],
    ] as const)('ends the same whatever the order its %s were stored in', (_, records) => {
      const inOrder = yearSoFar(octoberAfter(months, records));
      expect(inOrder.countedMonths).toEqual([...months, '2026-10']);
      const all = orders(months);
      expect(all).toHaveLength(24);
      for (const order of all) {
        expect(yearSoFar(octoberAfter(order, records)), order.join(', ')).toEqual(inOrder);
      }
    });
  });
});
