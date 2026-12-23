import { t } from '../../../../i18n/index.js';

/** The severities a report issue has, most serious first */
export type FormIssueSeverity = 'ERROR' | 'WARNING' | 'INFO';

/**
 * What the issues panel needs of a report issue. Reports differ in the name of the issue's
 * identifier (901א sends `code`, 973 sends `ruleId`) and in having a `path` or an `id`, so each of
 * them is optional: the generated issue types of both reports fit this shape as they are, and their
 * severity enums are these literals.
 */
export type FormIssue = {
  /** The row key, when the server sends one */
  id?: string;
  code?: string;
  ruleId?: string;
  severity: FormIssueSeverity;
  message: string;
  /** Where on the form the issue is (a field path), shown after the message */
  path?: string | null;
};

export type FormIssueGroup<T extends FormIssue = FormIssue> = {
  severity: FormIssueSeverity;
  issues: T[];
};

const SEVERITY_ORDER: readonly FormIssueSeverity[] = ['ERROR', 'WARNING', 'INFO'];

export const SEVERITY_LABELS: Record<FormIssueSeverity, string> = {
  ERROR: t('Errors'),
  WARNING: t('Warnings'),
  INFO: t('For information'),
};

/** The identifier of an issue, whichever name the report gives it */
export function issueCode(issue: FormIssue): string | undefined {
  return issue.code ?? issue.ruleId;
}

/** The issues grouped by severity, errors first; empty groups are left out */
export function groupIssues<T extends FormIssue>(issues: readonly T[]): FormIssueGroup<T>[] {
  return SEVERITY_ORDER.map(severity => ({
    severity,
    issues: issues.filter(issue => issue.severity === severity),
  })).filter(group => group.issues.length > 0);
}

/** How many errors there are: the print confirmation asks about them */
export function countErrors(issues: readonly Pick<FormIssue, 'severity'>[]): number {
  return issues.filter(issue => issue.severity === 'ERROR').length;
}
