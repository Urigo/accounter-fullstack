import { validate1214 } from '@accounter/opcn1214-generator';
import type { Report1214Issue } from '../../../__generated__/types.js';
import { FORM_1344_FIELDS_1214 } from '../../report-1344/domain/form-1344.js';
import type {
  Report1214AmountProto,
  Report1214BuildResult,
  Report1214IssueProto,
} from '../types.js';
import { CODE_SOURCES, REPORT_1214_AMOUNT_RULES } from './report-1214-amounts.helper.js';
import { REPORT_1214_FOREIGN_INCOME_RULES } from './report-1214-foreign-income.helper.js';
import { REPORT_1214_FORM_1344_RULES } from './report-1214-form-1344.helper.js';
import {
  REPORT_1214_SECURITIES_TURNOVER_RULES,
  SECURITIES_TURNOVER_CODE,
} from './report-1214-securities-turnover.helper.js';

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
 * The rules of the warnings that say the file lacks something nobody confirmed: one of its forms
 * could not be computed or lacks an answer. The file can be downloaded with them, but not made
 * final. The rules spelled out here are of the securities and foreign income records, which are not
 * written yet: import their constants once they are.
 *
 * A warning that an amount may be too low is not here: the amount is in the file, and whoever
 * finalizes the form reads the warning.
 */
const INCOMPLETE_FILE_RULES: ReadonlySet<string> = new Set([
  REPORT_1214_FOREIGN_INCOME_RULES.foreignIncomeFailed,
  // raised only while one of the codes 290 and 299 is not typed
  REPORT_1214_FOREIGN_INCOME_RULES.foreignIncomeMissing,
  'accounter.capitalGains.securitiesFormLeftOut',
  'accounter.capitalGains.securitiesFormOnPaper',
  'accounter.capitalGains.securitiesFormsFailed',
  'accounter.foreignAppendix.countryUnknown',
  'accounter.foreignAppendix.incomplete',
  'accounter.foreignAppendix.refundUnanswered',
  'accounter.foreignAppendix.tooManyCountries',
]);

/** What nothing fills in without the books: form 1344, which gives the losses, needs them too */
const BOOK_CODES: readonly string[] = [
  ...Object.entries(CODE_SOURCES)
    .filter(([, source]) => source?.requiresTaxData)
    .map(([code]) => code),
  ...Object.values(FORM_1344_FIELDS_1214),
];

/** The codes an uncomputed amount leaves out of the file, or to a default, until they are typed */
function codesToType({ ruleId, code }: Report1214IssueProto): readonly string[] {
  switch (ruleId) {
    case REPORT_1214_AMOUNT_RULES.computationFailed:
      return BOOK_CODES;
    case REPORT_1214_AMOUNT_RULES.computedInvalid:
    case REPORT_1214_FORM_1344_RULES.invalid:
    case REPORT_1214_FORM_1344_RULES.openingMissing:
      return code ? [code] : [];
    case REPORT_1214_SECURITIES_TURNOVER_RULES.securitiesTurnoverFailed:
      return [SECURITIES_TURNOVER_CODE];
    default:
      return [];
  }
}

/** The warnings that keep the form from being made final */
export function incompleteFileWarnings(
  warnings: readonly Report1214IssueProto[],
  amounts: ReadonlyArray<Pick<Report1214AmountProto, 'code' | 'source'>>,
): Report1214IssueProto[] {
  const typed = new Set(
    amounts.filter(({ source }) => source === 'OVERRIDE').map(({ code }) => code),
  );
  return warnings.filter(
    warning =>
      INCOMPLETE_FILE_RULES.has(warning.ruleId) ||
      codesToType(warning).some(code => !typed.has(code)),
  );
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
