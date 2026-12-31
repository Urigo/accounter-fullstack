import { validate1214 } from '@accounter/opcn1214-generator';
import type { Report1214Issue } from '../../../__generated__/types.js';
import type { Report1214BuildResult, Report1214IssueProto } from '../types.js';

const SEVERITIES = {
  error: 'ERROR',
  warning: 'WARNING',
  info: 'INFO',
} as const satisfies Record<Report1214IssueProto['severity'], Report1214Issue['severity']>;

/** A generator `Issue` or a mapping issue → GraphQL `Report1214Issue`. */
export function issueToGql(issue: Report1214IssueProto): Report1214Issue {
  return {
    ruleId: issue.ruleId,
    severity: SEVERITIES[issue.severity],
    message: issue.message,
    path: issue.path || null,
    code: issue.code ?? null,
    recordType: issue.recordType ?? null,
    recordIndex: issue.recordIndex ?? null,
    specRef: issue.specRef
      ? `p.${issue.specRef.page}${issue.specRef.note ? `: ${issue.specRef.note}` : ''}`
      : null,
  };
}

/**
 * The rules of the warnings that say the file is without one of its forms, because it could not be
 * computed or lacks an answer. The file can be downloaded with them, but not made final. By name:
 * the rules of the securities and foreign income records are written before those records exist.
 */
const INCOMPLETE_FILE_RULES: ReadonlySet<string> = new Set([
  'accounter.amounts.foreignIncomeFailed',
  'accounter.capitalGains.securitiesFormLeftOut',
  'accounter.capitalGains.securitiesFormsFailed',
  'accounter.foreignAppendix.countryUnknown',
  'accounter.foreignAppendix.incomplete',
  'accounter.foreignAppendix.refundUnanswered',
  'accounter.foreignAppendix.tooManyCountries',
]);

/** The warnings that keep the form from being made final */
export function incompleteFileWarnings(
  warnings: readonly Report1214IssueProto[],
): Report1214IssueProto[] {
  return warnings.filter(({ ruleId }) => INCOMPLETE_FILE_RULES.has(ruleId));
}

/** The generator's rule for input that does not have the shape of `Report1214Input`. */
const INPUT_SHAPE_RULE = 'input.shape';

/**
 * The issues of a built report: the mapping issues, then `validate1214` of the input (skipped when
 * no input could be built).
 *
 * A required identity member the books lack is already a mapping error at its path (e.g.
 * `company.phone`); the generator's `input.shape` issue at the same path says the same thing less
 * helpfully, so it is dropped. While any `input.shape` issue remains the generator stops there, so
 * the form's other rules only run in full once the identity is complete.
 */
export function collectReport1214Issues({
  input,
  mappingIssues,
}: Pick<Report1214BuildResult, 'input' | 'mappingIssues'>): {
  errors: Report1214IssueProto[];
  warnings: Report1214IssueProto[];
} {
  const result = input ? validate1214(input) : { errors: [], warnings: [] };
  const mappingErrorPaths = new Set(
    mappingIssues.filter(issue => issue.severity === 'error').map(issue => issue.path),
  );
  const notRepeated = (issue: Report1214IssueProto) =>
    !(issue.ruleId === INPUT_SHAPE_RULE && mappingErrorPaths.has(issue.path));
  return {
    errors: [
      ...mappingIssues.filter(issue => issue.severity === 'error'),
      ...result.errors.filter(notRepeated),
    ],
    warnings: [
      ...mappingIssues.filter(issue => issue.severity !== 'error'),
      ...result.warnings.filter(notRepeated),
    ],
  };
}
