import { describe, expect, it } from 'vitest';
import {
  auditPayslip,
  auditPayslips,
  calculateMonths,
  calculatePayslip,
  type AuditEntry,
  type PayslipInput,
  type PayslipResult,
  type RecordedPayslip,
} from '../src/index.js';
import { man, months, pension, salaryMonth, trainingFund } from './helpers.js';

const record = (s: PayslipResult): RecordedPayslip => ({
  taxableIncome: s.taxableIncome,
  insurableIncome: s.insurableIncome,
  incomeTax: s.incomeTax.amount,
  nationalInsurance: s.bituachLeumi.nationalInsurance,
  health: s.bituachLeumi.health,
  employerNationalInsurance: s.bituachLeumi.employer,
  pensionEmployee: s.pension.employee,
  pensionEmployer: s.pension.employer,
  severance: s.pension.severance,
  trainingFundEmployee: s.trainingFund.employee,
  trainingFundEmployer: s.trainingFund.employer,
  trainingFundBenefit: s.imputed.trainingFund,
  creditPoints: s.creditPoints.points,
  netToPay: s.netToPay,
});

const history = (
  inputs: PayslipInput[],
  change: (i: number, r: RecordedPayslip) => RecordedPayslip = (_, r) => r,
): AuditEntry[] => {
  const slips = calculateMonths(inputs);
  return inputs.map((input, i) => ({ input, recorded: change(i, record(slips[i]!)) }));
};

const codes = (entries: AuditEntry[]) => auditPayslips(entries).map(i => `${i.month} ${i.code}`);

describe('audit', () => {
  const inputs = months(2025).map(m =>
    salaryMonth(man, m, 20000, { funds: { pension, trainingFund } }),
  );

  it('a payroll that follows the rules has no issues', () => {
    expect(auditPayslips(history(inputs))).toEqual([]);
  });

  it('finds tax withheld by the monthly method', () => {
    const raise = [
      salaryMonth(man, '2025-01', 10000, { funds: { pension } }),
      salaryMonth(man, '2025-02', 30000, { funds: { pension } }),
    ];
    const monthly = calculateMonths(raise.map(i => ({ ...i, options: { taxMethod: 'monthly' } })));
    const issues = auditPayslips(
      history(raise, (i, r) => ({
        ...r,
        incomeTax: monthly[i]!.incomeTax.amount,
        netToPay: undefined,
      })),
    );
    expect(issues.map(i => i.code)).toEqual(['TAX_NOT_CUMULATIVE']);
    expect(issues[0]!.month).toBe('2025-02');
  });

  it('one wrong month does not make the later ones look wrong', () => {
    const entries = history(inputs.slice(0, 3), (i, r) =>
      i === 0
        ? { ...r, incomeTax: r.incomeTax! + 500, netToPay: undefined }
        : i === 1
          ? { ...r, incomeTax: r.incomeTax! - 500, netToPay: undefined }
          : r,
    );
    const issues = auditPayslips(entries);
    expect(issues.map(i => `${i.month} ${i.code}`)).toEqual(['2025-01 INCOME_TAX_MISMATCH']);
    expect(issues[0]!.actual! - issues[0]!.expected!).toBe(500);
  });

  it('finds the reduced Bituach Leumi band applied at a secondary employer', () => {
    const second = salaryMonth(man, '2025-03', 10000, {
      funds: { pension },
      bituachLeumi: { noReducedBand: true },
    });
    const asMain = calculatePayslip({ ...second, bituachLeumi: {} });
    const issues = auditPayslip({
      input: second,
      recorded: {
        nationalInsurance: asMain.bituachLeumi.nationalInsurance,
        health: asMain.bituachLeumi.health,
      },
    });
    expect(issues.map(i => i.code)).toEqual(['BL_BAND_MISUSE']);
  });

  it('finds a training-fund excess that was not taxed', () => {
    const entries = history(inputs.slice(0, 1), (_, r) => ({
      ...r,
      trainingFundBenefit: 0,
      taxableIncome: 20000,
      incomeTax: undefined,
      netToPay: undefined,
    }));
    expect(codes(entries)).toEqual([
      '2025-01 TAXABLE_INCOME_MISMATCH',
      '2025-01 MISSING_TRAINING_FUND_BENEFIT',
    ]);
  });

  it('checks credit points against Form 101, month by month and for the year', () => {
    const facts = { gender: 'male' as const, children: [{ birthYear: 2024 }] };
    const withFacts = months(2025).map(m => ({
      ...salaryMonth(man, m, 20000, { funds: { pension } }),
      creditPoints: undefined,
      form101: facts,
    }));
    // the payroll applied only the base 2.25 points: 4.5 points a month are missing
    const entries = history(withFacts, (_, r) => ({
      creditPoints: 2.25,
      taxableIncome: r.taxableIncome,
    }));
    const found = codes(entries);
    expect(found.filter(c => c.endsWith('CREDIT_POINTS_MISMATCH'))).toHaveLength(12);
    expect(found).toContain('2025-12 CREDIT_POINTS_YEAR_TOTAL');
    const yearIssue = auditPayslips(entries).find(i => i.code === 'CREDIT_POINTS_YEAR_TOTAL')!;
    expect(yearIssue).toMatchObject({ expected: 81, actual: 27 });
  });

  it('reports pay below the minimum wage and missing pension as errors', () => {
    const issues = auditPayslip({ input: salaryMonth(man, '2025-06', 5000), recorded: {} });
    expect(issues.map(i => [i.code, i.severity])).toEqual([
      ['BELOW_MINIMUM_WAGE', 'error'],
      ['PENSION_MISSING', 'error'],
    ]);
  });

  it('ignores differences within the tolerance', () => {
    const entries = history(inputs.slice(0, 1), (_, r) => ({
      ...r,
      incomeTax: r.incomeTax! + 1,
      netToPay: r.netToPay! - 1,
    }));
    expect(auditPayslips(entries)).toEqual([]);
    expect(auditPayslips(entries, { tolerance: 0 }).map(i => i.code)).toEqual([
      'INCOME_TAX_MISMATCH',
      'NET_MISMATCH',
    ]);
  });

  it('starts from a given year-to-date state', () => {
    const slips = calculateMonths(inputs.slice(0, 6));
    const issues = auditPayslip({
      input: inputs[6]!,
      ytd: slips[5]!.ytd,
      recorded: record(calculatePayslip({ ...inputs[6]!, ytd: slips[5]!.ytd })),
    });
    expect(issues).toEqual([]);
  });
});
