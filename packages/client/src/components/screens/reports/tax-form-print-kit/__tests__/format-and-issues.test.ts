import { describe, expect, it } from 'vitest';
import { checkbox, formatFormAmount, formatFormDate, formatFormPercent } from '../format.js';
import { countErrors, groupIssues, issueCode, SEVERITY_LABELS, type FormIssue } from '../issues.js';

describe('form formatters', () => {
  it('prints whole shekels with thousands separators and a true minus sign', () => {
    expect(formatFormAmount(1234567.4)).toBe('1,234,567');
    expect(formatFormAmount(999.5)).toBe('1,000');
    expect(formatFormAmount(0)).toBe('0');
    expect(formatFormAmount(-2500)).toBe('−2,500');
  });

  it('prints a share with two decimals and a percent sign', () => {
    expect(formatFormPercent(12.5)).toBe('12.50%');
    expect(formatFormPercent(0)).toBe('0.00%');
  });

  it('prints a date as D/M/YYYY and leaves anything else as it came', () => {
    expect(formatFormDate('2024-06-03')).toBe('3/6/2024');
    expect(formatFormDate('soon')).toBe('soon');
  });

  it('ticks a box only for true', () => {
    expect(checkbox(true)).toBe('☑');
    expect(checkbox(false)).toBe('☐');
    expect(checkbox(null)).toBe('☐');
    expect(checkbox(undefined)).toBe('☐');
  });
});

describe('issues', () => {
  const issues: FormIssue[] = [
    { code: 'I1', severity: 'INFO', message: 'info' },
    { code: 'W1', severity: 'WARNING', message: 'warning' },
    { ruleId: 'E1', severity: 'ERROR', message: 'error', path: 'partA.field1' },
    { code: 'E2', severity: 'ERROR', message: 'error 2' },
  ];

  it('groups by severity, errors first, and leaves empty groups out', () => {
    expect(groupIssues(issues).map(group => [group.severity, group.issues.length])).toEqual([
      ['ERROR', 2],
      ['WARNING', 1],
      ['INFO', 1],
    ]);
    expect(groupIssues(issues.filter(issue => issue.severity === 'INFO'))).toHaveLength(1);
    expect(groupIssues([])).toEqual([]);
  });

  it('keeps the order of the issues inside a group', () => {
    const [errors] = groupIssues(issues);
    expect(errors.issues.map(issue => issue.message)).toEqual(['error', 'error 2']);
  });

  it('counts the errors', () => {
    expect(countErrors(issues)).toBe(2);
    expect(countErrors([])).toBe(0);
  });

  it('names an issue by its code or its ruleId', () => {
    expect(issueCode({ code: 'A', severity: 'INFO', message: '' })).toBe('A');
    expect(issueCode({ ruleId: 'B', severity: 'INFO', message: '' })).toBe('B');
    expect(issueCode({ severity: 'INFO', message: '' })).toBeUndefined();
  });

  it('labels every severity', () => {
    expect(Object.keys(SEVERITY_LABELS).sort()).toEqual(['ERROR', 'INFO', 'WARNING']);
  });
});
