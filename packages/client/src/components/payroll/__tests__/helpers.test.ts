import { describe, expect, it } from 'vitest';
import { CombinedError } from 'urql';
import { GraphQLError } from 'graphql';
import { PayrollAuditSeverity, WorkerEmploymentType } from '../../../gql/schema-types.js';
import {
  addMonths,
  behindPreview,
  describePayrollError,
  isUnavailableError,
  relativeChange,
} from '../../../helpers/payroll.js';
import { groupFindings } from '../audit/index.js';
import { workerTabsFor } from '../worker/index.js';

function errorWithCode(code: string): CombinedError {
  return new CombinedError({
    graphQLErrors: [new GraphQLError('server message', { extensions: { code } })],
  });
}

describe('payroll helpers', () => {
  it('steps months across years', () => {
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-11', 2)).toBe('2027-01');
  });

  it('measures the change against the previous month', () => {
    expect(relativeChange(110, 100)).toBeCloseTo(0.1);
    expect(relativeChange(100, null)).toBeNull();
  });

  it('marks a missing calculator or forms package as unavailable, not as a failure', () => {
    const engine = describePayrollError(errorWithCode('PAYROLL_ENGINE_UNAVAILABLE'));
    expect(engine.code).toBe('PAYROLL_ENGINE_UNAVAILABLE');
    expect(isUnavailableError(engine)).toBe(true);
    const finalized = describePayrollError(errorWithCode('PAYROLL_MONTH_FINALIZED'));
    expect(isUnavailableError(finalized)).toBe(false);
  });

  it('says who sets the deduction file number a form is missing', () => {
    const missing = describePayrollError(errorWithCode('PAYROLL_EMPLOYER_SETTINGS_MISSING'));
    expect(missing.message).toContain('deduction file number');
    expect(missing.message).toContain('The business owner sets it');
    expect(isUnavailableError(missing)).toBe(false);
  });

  it('explains invalid inputs and missing rules, keeping the server’s detail', () => {
    const invalid = describePayrollError(errorWithCode('PAYROLL_INPUT_INVALID'));
    expect(invalid.code).toBe('PAYROLL_INPUT_INVALID');
    expect(invalid.message).toContain('inputs are invalid');
    expect(invalid.message).toContain('server message');
    expect(isUnavailableError(invalid)).toBe(false);
    const rules = describePayrollError(errorWithCode('PAYROLL_RULES_MISSING'));
    expect(rules.message).toContain('rules');
    expect(rules.message).toContain('server message');
    expect(isUnavailableError(rules)).toBe(false);
  });
});

describe('a run against the month as it is calculated now', () => {
  /** The month's gross, and how many months each worker's year-to-date amounts count. */
  const month = (gross: number, monthsCounted: Record<string, number>) => ({
    totals: { gross },
    payslips: Object.entries(monthsCounted).map(([workerId, months]) => ({
      workerId,
      ytd: { months },
    })),
  });
  const preview = month(45_000, { w1: 11, w2: 11 });
  const upToDate = { grossDiffers: false, leavesOutStoredMonth: false };

  it('is up to date with the same amounts, give or take rounding', () => {
    expect(behindPreview(month(45_000.4, { w1: 11, w2: 11 }), preview)).toEqual(upToDate);
  });

  it('is behind when the gross changed, either way', () => {
    for (const gross of [44_000, 46_000]) {
      expect(behindPreview(month(gross, { w1: 11, w2: 11 }), preview)).toEqual({
        grossDiffers: true,
        leavesOutStoredMonth: false,
      });
    }
  });

  it('is behind when one worker’s amounts count fewer months, with the same gross', () => {
    expect(behindPreview(month(45_000, { w1: 11, w2: 10 }), preview)).toEqual({
      grossDiffers: false,
      leavesOutStoredMonth: true,
    });
  });

  it('is not behind for a worker the preview leaves out', () => {
    expect(behindPreview(month(45_000, { w1: 11, w3: 2 }), preview)).toEqual(upToDate);
  });

  it('is not said to be behind while one of the two is not there', () => {
    expect(behindPreview(null, preview)).toEqual(upToDate);
    expect(behindPreview(preview, undefined)).toEqual(upToDate);
  });
});

describe('worker tabs', () => {
  it('gives a worker paid abroad only the profile', () => {
    expect(workerTabsFor(WorkerEmploymentType.IsraeliEmployee)).toContain('payslips');
    expect(workerTabsFor(WorkerEmploymentType.IsraeliEmployee)).toContain('pension');
    expect(workerTabsFor(WorkerEmploymentType.ForeignContractor)).toEqual(['profile']);
  });
});

describe('audit findings', () => {
  const finding = (
    id: string,
    workerId: string,
    name: string,
    month: string,
    severity: PayrollAuditSeverity,
  ) => ({
    id,
    workerId,
    worker: { id: workerId, name },
    month,
    code: 'CODE',
    severity,
    message: 'message',
    expected: 1,
    actual: 2,
    salaryCharge: null,
  });

  it('groups by employee, the one with errors first, then by month, newest first', () => {
    const groups = groupFindings([
      finding('a', 'w1', 'Avi Sample', '2026-10', PayrollAuditSeverity.Warning),
      finding('b', 'w2', 'Noa Example', '2026-09', PayrollAuditSeverity.Info),
      finding('c', 'w2', 'Noa Example', '2026-10', PayrollAuditSeverity.Error),
      finding('d', 'w2', 'Noa Example', '2026-10', PayrollAuditSeverity.Warning),
    ]);
    expect(groups.map(group => group.name)).toEqual(['Noa Example', 'Avi Sample']);
    expect(groups[0].months.map(month => month.month)).toEqual(['2026-10', '2026-09']);
    expect(groups[0].months[0].findings.map(item => item.severity)).toEqual([
      PayrollAuditSeverity.Error,
      PayrollAuditSeverity.Warning,
    ]);
  });
});
