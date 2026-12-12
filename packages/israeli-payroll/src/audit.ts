import { annualCreditPoints } from './credit-points/compute.js';
import { monthOf, yearOf, type YearMonth } from './dates.js';
import { roundTo } from './money.js';
import { calculatePayslip } from './payslip.js';
import { getRules } from './rules/index.js';
import type { PayslipInput, PayslipResult, YtdState } from './types.js';

/** A payslip as another system (or a person) produced it. Every field optional: only given ones are checked. */
export interface RecordedPayslip {
  taxableIncome?: number;
  insurableIncome?: number;
  incomeTax?: number;
  nationalInsurance?: number;
  health?: number;
  employerNationalInsurance?: number;
  pensionEmployee?: number;
  pensionEmployer?: number;
  severance?: number;
  trainingFundEmployee?: number;
  trainingFundEmployer?: number;
  /** The taxable training-fund excess booked this month. */
  trainingFundBenefit?: number;
  creditPoints?: number;
  netToPay?: number;
}

export interface AuditEntry {
  /**
   * The month's inputs as they were. Only the first month's `ytd` is used (as the state before the
   * history starts); after that the audit carries its own.
   */
  input: PayslipInput;
  recorded: RecordedPayslip;
}

export type AuditSeverity = 'error' | 'warning' | 'info';

export interface AuditIssue {
  employeeId: string;
  month: YearMonth;
  code: string;
  severity: AuditSeverity;
  message: string;
  expected?: number;
  actual?: number;
}

export interface AuditOptions {
  /** Differences up to this many shekels are ignored. Default 2. */
  tolerance?: number;
}

const WARNING_SEVERITY: Record<string, AuditSeverity> = {
  BELOW_MINIMUM_WAGE: 'error',
  PENSION_MISSING: 'error',
  PENSION_EMPLOYEE_BELOW_MINIMUM: 'error',
  PENSION_EMPLOYER_BELOW_MINIMUM: 'error',
  SEVERANCE_BELOW_MINIMUM: 'error',
  NEGATIVE_NET: 'warning',
};

/**
 * Re-runs a payroll history against the rules and lists what does not follow them: pay below the
 * minimum wage, pension below the mandatory minimum, credit points that do not match the Form 101
 * facts (month and year), a missing training-fund excess, Bituach Leumi band misuse, income tax that
 * is not cumulative, and every amount that differs from the recalculation.
 *
 * Each month is recalculated on the recorded history before it (the tax and credit points already
 * applied), so one wrong month does not make every later month look wrong.
 */
export function auditPayslips(history: AuditEntry[], options: AuditOptions = {}): AuditIssue[] {
  const tolerance = options.tolerance ?? 2;
  const issues: AuditIssue[] = [];
  const byEmployee = new Map<string, AuditEntry[]>();
  for (const e of history) {
    const list = byEmployee.get(e.input.employee.id) ?? [];
    list.push(e);
    byEmployee.set(e.input.employee.id, list);
  }
  for (const [employeeId, entries] of byEmployee) {
    entries.sort((a, b) => a.input.month.localeCompare(b.input.month));
    let ytd: YtdState | undefined;
    for (let i = 0; i < entries.length; i++) {
      const { input, recorded } = entries[i]!;
      const month = input.month;
      const add = (
        code: string,
        severity: AuditSeverity,
        message: string,
        expected?: number,
        actual?: number,
      ) =>
        issues.push({
          employeeId,
          month,
          code,
          severity,
          message,
          ...(expected === undefined ? {} : { expected }),
          ...(actual === undefined ? {} : { actual }),
        });
      const base: PayslipInput = ytd ? { ...input, ytd } : { ...input };
      const prior = base.ytd;
      const computed = calculatePayslip(base);

      for (const w of computed.warnings) {
        const severity = WARNING_SEVERITY[w.code];
        if (severity) add(w.code, severity, w.message);
      }
      const compare = (
        code: string,
        label: string,
        expected: number,
        actual: number | undefined,
      ) => {
        if (actual === undefined) return false;
        if (Math.abs(expected - actual) <= tolerance) return false;
        add(code, 'error', `${label}: expected ${expected}, recorded ${actual}.`, expected, actual);
        return true;
      };

      // income tax: cumulative, and did the record follow the monthly method instead?
      if (
        recorded.incomeTax !== undefined &&
        Math.abs(computed.incomeTax.amount - recorded.incomeTax) > tolerance
      ) {
        const monthly = calculatePayslip({
          ...base,
          options: { ...input.options, taxMethod: 'monthly' },
        });
        if (
          computed.incomeTax.method === 'cumulative' &&
          Math.abs(monthly.incomeTax.amount - recorded.incomeTax) <= tolerance
        ) {
          add(
            'TAX_NOT_CUMULATIVE',
            'error',
            `Income tax ${recorded.incomeTax} follows the monthly method; the cumulative method gives ${computed.incomeTax.amount}.`,
            computed.incomeTax.amount,
            recorded.incomeTax,
          );
        } else {
          compare(
            'INCOME_TAX_MISMATCH',
            'Income tax',
            computed.incomeTax.amount,
            recorded.incomeTax,
          );
        }
      }
      compare(
        'TAXABLE_INCOME_MISMATCH',
        'Taxable income',
        computed.taxableIncome,
        recorded.taxableIncome,
      );
      compare(
        'INSURABLE_INCOME_MISMATCH',
        'Insurable income',
        computed.insurableIncome,
        recorded.insurableIncome,
      );

      // Bituach Leumi, and whether a mismatch is the reduced band applied (or not) by mistake
      const blFields: Array<[string, number, number | undefined]> = [
        ['National insurance', computed.bituachLeumi.nationalInsurance, recorded.nationalInsurance],
        ['Health insurance', computed.bituachLeumi.health, recorded.health],
        [
          'Employer national insurance',
          computed.bituachLeumi.employer,
          recorded.employerNationalInsurance,
        ],
      ];
      const blWrong = blFields.filter(([, e, a]) => a !== undefined && Math.abs(e - a) > tolerance);
      if (blWrong.length) {
        const toggled = calculatePayslip({
          ...base,
          bituachLeumi: {
            ...input.bituachLeumi,
            noReducedBand: !input.bituachLeumi?.noReducedBand,
          },
        });
        const toggledMatches =
          (recorded.nationalInsurance === undefined ||
            Math.abs(toggled.bituachLeumi.nationalInsurance - recorded.nationalInsurance) <=
              tolerance) &&
          (recorded.health === undefined ||
            Math.abs(toggled.bituachLeumi.health - recorded.health) <= tolerance);
        if (toggledMatches) {
          add(
            'BL_BAND_MISUSE',
            'error',
            input.bituachLeumi?.noReducedBand
              ? 'The reduced Bituach Leumi band was applied although another employer applies it.'
              : 'The reduced Bituach Leumi band was not applied although this is the main employer.',
          );
        } else {
          for (const [label, e, a] of blWrong) {
            add('BL_MISMATCH', 'error', `${label}: expected ${e}, recorded ${a}.`, e, a);
          }
        }
      }
      compare(
        'PENSION_MISMATCH',
        'Employee pension',
        computed.pension.employee,
        recorded.pensionEmployee,
      );
      compare(
        'PENSION_MISMATCH',
        'Employer pension',
        computed.pension.employer,
        recorded.pensionEmployer,
      );
      compare('PENSION_MISMATCH', 'Severance', computed.pension.severance, recorded.severance);
      compare(
        'TRAINING_FUND_MISMATCH',
        'Employee training fund',
        computed.trainingFund.employee,
        recorded.trainingFundEmployee,
      );
      compare(
        'TRAINING_FUND_MISMATCH',
        'Employer training fund',
        computed.trainingFund.employer,
        recorded.trainingFundEmployer,
      );
      if (
        computed.imputed.trainingFund > tolerance &&
        (recorded.trainingFundBenefit ?? 0) === 0 &&
        recorded.trainingFundBenefit !== undefined
      ) {
        add(
          'MISSING_TRAINING_FUND_BENEFIT',
          'error',
          `Employer training-fund deposits above the exempt ceiling were not taxed (expected ${computed.imputed.trainingFund}).`,
          computed.imputed.trainingFund,
          0,
        );
      } else {
        compare(
          'TRAINING_FUND_BENEFIT_MISMATCH',
          'Training fund taxable benefit',
          computed.imputed.trainingFund,
          recorded.trainingFundBenefit,
        );
      }
      if (
        recorded.creditPoints !== undefined &&
        input.form101 &&
        input.creditPoints === undefined &&
        Math.abs(computed.creditPoints.points - recorded.creditPoints) > 0.001
      ) {
        add(
          'CREDIT_POINTS_MISMATCH',
          'warning',
          `Credit points ${recorded.creditPoints} do not match Form 101 (${computed.creditPoints.points} this month).`,
          computed.creditPoints.points,
          recorded.creditPoints,
        );
      }
      compare('NET_MISMATCH', 'Net to pay', computed.netToPay, recorded.netToPay);

      // carry the recorded history forward
      const next: YtdState = { ...computed.ytd };
      if (recorded.incomeTax !== undefined)
        next.incomeTax = roundTo(
          (prior?.taxYear === computed.ytd.taxYear ? prior.incomeTax : 0) + recorded.incomeTax,
          2,
        );
      if (recorded.creditPoints !== undefined) {
        const sameYear = prior?.taxYear === computed.ytd.taxYear;
        const pointValue = getRules(month, {
          allowFallbackToLatestYear: true,
          ...input.options?.rules,
        }).incomeTax.creditPointValue;
        next.creditPointsApplied = roundTo(
          (sameYear ? prior!.creditPointsApplied : 0) + recorded.creditPoints,
          4,
        );
        next.personalCredit =
          (sameYear ? prior!.personalCredit : 0) + recorded.creditPoints * pointValue;
      }
      ytd = next;

      // year end: the points applied over the year against the year's entitlement
      const nextEntry = entries[i + 1];
      const yearEnds = !nextEntry || yearOf(nextEntry.input.month) !== yearOf(month);
      if (yearEnds && input.form101 && monthOf(month) === 12) {
        const startMonth =
          input.employee.startDate.slice(0, 4) === String(yearOf(month))
            ? Number(input.employee.startDate.slice(5, 7))
            : 1;
        const entitled = annualCreditPoints(input.form101, yearOf(month), startMonth);
        if (Math.abs(entitled - ytd.creditPointsApplied) > 0.01) {
          add(
            'CREDIT_POINTS_YEAR_TOTAL',
            'warning',
            `Credit points applied in ${yearOf(month)}: ${ytd.creditPointsApplied}; the Form 101 facts give ${entitled}.`,
            entitled,
            ytd.creditPointsApplied,
          );
        }
      }
    }
  }
  return issues;
}

/** Audits a single month given the state before it. */
export function auditPayslip(
  entry: AuditEntry & { ytd?: YtdState },
  options?: AuditOptions,
): AuditIssue[] {
  return auditPayslips(
    [{ ...entry, input: { ...entry.input, ...(entry.ytd ? { ytd: entry.ytd } : {}) } }],
    options,
  );
}

export type { PayslipResult };
