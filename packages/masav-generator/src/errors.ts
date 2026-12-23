import type { MasavIssue } from './types.js';

/** Thrown by `generateMasavCreditFile` when the input cannot be written as a valid file. */
export class MasavValidationError extends Error {
  readonly issues: readonly MasavIssue[];

  constructor(issues: readonly MasavIssue[]) {
    super(
      `Invalid MASAV input (${issues.length} issue${issues.length === 1 ? '' : 's'}):\n` +
        issues.map(issue => `- ${issue.path}: ${issue.message}`).join('\n'),
    );
    this.name = 'MasavValidationError';
    this.issues = issues;
  }
}
