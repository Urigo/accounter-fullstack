import { isUtilizedAboveTotal, type Form1344Result } from '../../report-1344/domain/form-1344.js';
import type { Report1214AmountProto, Report1214IssueProto } from '../types.js';

/** Rule IDs of what form 1344 says about the losses carried to the next year on form 1214. */
export const REPORT_1214_FORM_1344_RULES = {
  /** warning: a loss set by hand differs from row 5 of form 1344. */
  differs: 'accounter.amounts.form1344Differs',
  /** warning: a column of form 1344 offsets more losses than it has, so it gives no amount. */
  invalid: 'accounter.amounts.form1344Invalid',
} as const;

/**
 * Compares the losses carried to the next year with the year's form 1344, which fills them unless
 * the profile sets them (`CODE_SOURCES`). A loss set by hand is used, as with every other code, and
 * a different one on form 1344 is a warning: the two forms are filed together. Pure.
 */
export function form1344Issues(
  year: number,
  form1344: Form1344Result | null,
  rows: ReadonlyArray<Pick<Report1214AmountProto, 'code' | 'amount' | 'source'>>,
): Report1214IssueProto[] {
  const issues: Report1214IssueProto[] = [];
  for (const column of form1344?.columns ?? []) {
    const code = column.field1214;
    const path = `amounts["${code}"]`;
    if (isUtilizedAboveTotal(column)) {
      issues.push({
        ruleId: REPORT_1214_FORM_1344_RULES.invalid,
        severity: 'warning',
        path,
        code,
        message: `Code ${code} is not filled from form 1344 of ${year}: the form offsets losses of ${column.utilized.amount ?? 0} (row 4) out of ${column.total ?? 0} (row 3). Correct form 1344`,
      });
      continue;
    }
    const row = rows.find(candidate => candidate.code === code);
    const carried = column.carriedForward ?? 0;
    if (row?.source === 'OVERRIDE' && row.amount !== carried) {
      issues.push({
        ruleId: REPORT_1214_FORM_1344_RULES.differs,
        severity: 'warning',
        path,
        code,
        message: `Code ${code} (loss carried to the next year) is set by hand to ${row.amount}, while form 1344 of ${year} carries ${carried}. The amount set by hand is used: remove it from the 1214 profile to use the one of form 1344, or correct form 1344`,
      });
    }
  }
  return issues;
}
