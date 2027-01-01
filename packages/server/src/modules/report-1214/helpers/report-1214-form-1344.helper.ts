import {
  FORM_1344_FIELDS_1214,
  form1344CarriedToCompare,
  form1344ColumnStatus,
  type Form1344Result,
} from '../../report-1344/domain/form-1344.js';
import type { Report1214AmountProto, Report1214IssueProto } from '../types.js';

/** Rule IDs of what form 1344 says about the losses carried to the next year on form 1214. */
export const REPORT_1214_FORM_1344_RULES = {
  /** warning: a loss set by hand differs from row 5 of form 1344. */
  differs: 'accounter.amounts.form1344Differs',
  /** warning: a column of form 1344 has an error, so it gives no amount to use or compare with. */
  invalid: 'accounter.amounts.form1344Invalid',
  /**
   * warning: losses of earlier years were never entered on form 1344, so it gives no amount to use
   * or compare with.
   */
  openingMissing: 'accounter.amounts.form1344OpeningMissing',
} as const;

/**
 * Compares the losses carried to the next year with the year's form 1344, which fills them unless
 * the profile sets them (`CODE_SOURCES`), and says why a loss on form 1344 did not fill its field.
 * A loss set by hand is used, as with every other code, and a different one on form 1344 is a
 * warning: the two forms are filed together. When form 1344 has no loss at all, a loss set by hand is
 * compared only with a column where something is typed, such as a 0 in row 1. Pure.
 */
export function form1344Issues(
  year: number,
  form1344: Form1344Result | null,
  rows: ReadonlyArray<Pick<Report1214AmountProto, 'code' | 'amount' | 'source'>>,
): Report1214IssueProto[] {
  if (!form1344) {
    return [];
  }
  const issues: Report1214IssueProto[] = [];
  const warn = (ruleId: string, code: string, message: string) =>
    issues.push({ ruleId, severity: 'warning', path: `amounts["${code}"]`, code, message });
  const setByHand = new Map(
    rows.filter(({ source }) => source === 'OVERRIDE').map(({ code, amount }) => [code, amount]),
  );

  for (const column of form1344.columns) {
    const code = column.field1214;
    const status = form1344ColumnStatus(form1344, column);
    const amount = setByHand.get(code);
    if (amount !== undefined) {
      const carried = form1344CarriedToCompare(form1344, column);
      if (carried === amount || (carried === null && status !== 'ERROR')) {
        continue;
      }
      // Removing the amount is offered only where form 1344 then fills the field: not from a zero in
      // row 1 when no column has a loss, as the form is not attached then
      switch (status === 'CONFIRMED' && !form1344.required ? 'EMPTY' : status) {
        case 'CONFIRMED':
          warn(
            REPORT_1214_FORM_1344_RULES.differs,
            code,
            `Code ${code} (loss carried to the next year) is set by hand to ${amount}, while form 1344 of ${year} carries ${carried}. The amount set by hand is used: remove it from the 1214 profile to use the one of form 1344, or correct form 1344`,
          );
          break;
        case 'UNCONFIRMED':
          warn(
            REPORT_1214_FORM_1344_RULES.openingMissing,
            code,
            `Code ${code} (loss carried to the next year) is set by hand to ${amount} and cannot be compared with form 1344 of ${year}, which has no losses of earlier years entered (row 1). The amount set by hand is used. Type them on form 1344, or 0 when there are none`,
          );
          break;
        case 'EMPTY':
          warn(
            REPORT_1214_FORM_1344_RULES.differs,
            code,
            `Code ${code} (loss carried to the next year) is set by hand to ${amount}, while form 1344 of ${year} has no loss in its column. The amount set by hand is used. If there is such a loss, type it on form 1344 too`,
          );
          break;
        case 'ERROR':
          warn(
            REPORT_1214_FORM_1344_RULES.invalid,
            code,
            `Code ${code} (loss carried to the next year) is set by hand to ${amount} and cannot be compared with form 1344 of ${year}, whose column has an error. Correct form 1344`,
          );
          break;
      }
    } else if (status === 'ERROR') {
      warn(
        REPORT_1214_FORM_1344_RULES.invalid,
        code,
        `Code ${code} (loss carried to the next year) is not filled from form 1344 of ${year}, whose column has an error. Correct form 1344`,
      );
    } else if (status === 'UNCONFIRMED' && (column.total ?? 0) > 0) {
      warn(
        REPORT_1214_FORM_1344_RULES.openingMissing,
        code,
        `Code ${code} (loss carried to the next year) is not filled from form 1344 of ${year}, which has a loss of ${column.carriedForward ?? 0} to carry but no losses of earlier years entered (row 1). Type them there, or 0 when there are none`,
      );
    }
  }

  // The books know of earlier losses that are on neither form
  const business = FORM_1344_FIELDS_1214.BUSINESS;
  if (
    issues.length === 0 &&
    form1344.issues.some(({ code }) => code === 'OPENING_MISSING') &&
    form1344.columns.every(({ field1214 }) => !setByHand.has(field1214))
  ) {
    warn(
      REPORT_1214_FORM_1344_RULES.openingMissing,
      business,
      `The books carry a deferred tax asset from earlier loss years into ${year}, but no losses of earlier years are entered on form 1344 (row 1), so the losses carried to the next year are not filled. Type them on form 1344`,
    );
  }
  return issues;
}
