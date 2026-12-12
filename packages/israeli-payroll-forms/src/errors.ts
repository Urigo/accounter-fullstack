/** One problem in the input, with the path of the field it is about. */
export interface PayrollFormIssue {
  /** Path of the field in the input, e.g. `employees[2].id`. */
  path: string;
  message: string;
}

/** Thrown by every renderer and generator when the input cannot produce a correct form or file. */
export class PayrollFormValidationError extends Error {
  readonly issues: readonly PayrollFormIssue[];

  constructor(form: string, issues: readonly PayrollFormIssue[]) {
    super(
      `Invalid ${form} input (${issues.length} issue${issues.length === 1 ? '' : 's'}):\n` +
        issues.map(issue => `- ${issue.path}: ${issue.message}`).join('\n'),
    );
    this.name = 'PayrollFormValidationError';
    this.issues = issues;
  }
}
