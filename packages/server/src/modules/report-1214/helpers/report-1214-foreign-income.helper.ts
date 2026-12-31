import type { Injector } from 'graphql-modules';
import { supportedTaxYears } from '@accounter/opcn1214-generator';
import { getLogger, serializeError } from '../../../observability/log.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { parseStoredReport1323 } from '../../report-1323/helpers/final-model.helper.js';
import { TOTAL_INCOME, TOTAL_LOSS } from '../../report-1323/helpers/form-1323-cells.helper.js';
import { amountOfForm } from '../../report-1323/helpers/form-1323.helper.js';
import { loadReport1323Source } from '../../report-1323/helpers/report-1323-input.helper.js';
import {
  ACCOUNTANT_ANSWERS_CHECK,
  buildReport1323,
  type Report1323Model,
} from '../../report-1323/helpers/report-1323.helper.js';
import { Report1323Provider } from '../../report-1323/providers/report-1323.provider.js';
import type { Report1214AmountProto, Report1214IssueProto } from '../types.js';
import type { Report1214ForeignFormSource } from './report-1214-foreign-appendix.helper.js';

const { log } = getLogger(import.meta.url);

/** The record 1000 codes the totals of form 1323 go to; see `CODE_SOURCES` */
export const FOREIGN_INCOME_CODE = '290';
export const FOREIGN_LOSS_CODE = '299';

export const REPORT_1214_FOREIGN_INCOME_RULES = {
  /** warning: form 1323 could not be read: 290 and 299 have no amount, and the file no form. */
  foreignIncomeFailed: 'accounter.amounts.foreignIncomeFailed',
  /** warning: the amounts are used although checks of form 1323 fail. */
  foreignIncomeUnchecked: 'accounter.amounts.foreignIncomeUnchecked',
  /** warning: form 1323 gives neither code an amount, and checks of it fail. */
  foreignIncomeMissing: 'accounter.amounts.foreignIncomeMissing',
  /** warning: an amount is used although the accountant has not confirmed how the form states it. */
  foreignIncomeUnconfirmed: 'accounter.amounts.foreignIncomeUnconfirmed',
  /** warning: the loss from abroad may be stated in form 1344 too. */
  foreignLossOnForm1344: 'accounter.amounts.foreignLossOnForm1344',
  /**
   * The stored override of 290 or 299 differs from the total of form 1323. A warning when the file
   * has the form too, and so states both; else info.
   */
  foreignIncomeOverridden: 'accounter.amounts.foreignIncomeOverridden',
} as const;

/** The totals of the year's form 1323 */
export type Report1214ForeignIncomeTotals = {
  /** Null when the form has none */
  income: number | null;
  loss: number | null;
  /** How many checks of the form fail */
  failedChecks: number;
  /** Whether the form waits for the accountant to confirm how its figures are stated */
  awaitsAccountant: boolean;
};

/**
 * The totals and the form they are of, always of one copy, or `null` with the reason (if there is
 * one) as an issue.
 */
export interface Report1214ForeignIncome {
  totals: Report1214ForeignIncomeTotals | null;
  source: Report1214ForeignFormSource | null;
  issues: Report1214IssueProto[];
}

const foreignIncomeIssue = (
  code: string,
  ruleId: string,
  severity: Report1214IssueProto['severity'],
  message: string,
): Report1214IssueProto => ({ ruleId, severity, path: `amounts["${code}"]`, code, message });

const foreignIncomeOf = (
  { form, checks }: Report1323Model,
  isFinal: boolean,
): Report1214ForeignIncome => ({
  totals: {
    income: amountOfForm(form, TOTAL_INCOME),
    loss: amountOfForm(form, TOTAL_LOSS),
    failedChecks: checks.filter(check => check.status === 'FAIL').length,
    awaitsAccountant: checks.some(check => check.key === ACCOUNTANT_ANSWERS_CHECK),
  },
  source: { isFinal, form },
  issues: [],
});

/**
 * Loads the year's form 1323, once, for codes 290 and 299 and for the file: the final copy of a year
 * that was finalized, else the form as computed now, with what a person typed on it. Nothing is
 * read for a year without a generator layout or a business without an admin context. A failure is a
 * warning: the report goes on without the computed amounts and without the form.
 */
export async function loadReport1214ForeignIncome(
  injector: Injector,
  ownerId: string,
  year: number,
): Promise<Report1214ForeignIncome> {
  if (!supportedTaxYears().includes(year)) {
    return { totals: null, source: null, issues: [] };
  }
  try {
    const adminContext = await injector
      .get(AdminContextProvider)
      .adminContextByOwnerIdLoader.load(ownerId);
    if (!adminContext) {
      return { totals: null, source: null, issues: [] };
    }
    const provider = injector.get(Report1323Provider);
    const final = await provider.getFinal(ownerId, year);
    if (final) {
      const stored = parseStoredReport1323(final.final_model);
      if (!stored) {
        throw new Error(
          `The finalized form 1323 of ${year} is stored in a way this version cannot read`,
        );
      }
      return foreignIncomeOf(stored, true);
    }
    const [source, cells] = await Promise.all([
      loadReport1323Source(injector, { ownerId, year }),
      provider.getCells(ownerId, year),
    ]);
    const model = buildReport1323({
      ownerId,
      year,
      ...source,
      cells: cells ?? {},
      // the report compares the form with nothing: form 1323 does that itself
      taxComputation: 'NOT_READ',
    });
    return foreignIncomeOf(model, false);
  } catch (error) {
    log('error', 'report-1214-foreign-income-failed', { year, error: serializeError(error) });
    return {
      totals: null,
      source: null,
      issues: [
        foreignIncomeIssue(
          FOREIGN_INCOME_CODE,
          REPORT_1214_FOREIGN_INCOME_RULES.foreignIncomeFailed,
          'warning',
          `Form 1323 of ${year} could not be read, so the file of form 1214 is without it, and the income and the loss from abroad (codes 290 and 299) have no computed amounts. Typing the two codes in the 1214 profile does not add the form to the file: open form 1323 to see what is wrong, and fix it before filing`,
        ),
      ],
    };
  }
}

/**
 * What a reader of the report should know about the income and the loss from abroad (290, 299).
 * Pure.
 *
 * - warning: a computed amount is used while the accountant has not confirmed how form 1323 states
 *   it. One for each code, on every report that has it: a year whose report had no such code before
 *   the form existed must not get one unnoticed.
 * - warning: a computed amount is used although checks of form 1323 fail.
 * - warning: neither code has an amount, checks of form 1323 fail, and not both codes are set by
 *   hand: income that the form could not state would otherwise be missing without a word.
 * - warning: there is a loss from abroad, which form 1344 can have in its securities losses too.
 * - warning: the form is in the file although checks of it fail, and both codes are set by hand.
 * - warning or info: a stored override replaces a different total of form 1323. A warning when the
 *   form is in the file (`isAttached`), whose own totals then contradict the code.
 */
export function foreignIncomeIssues(
  year: number,
  totals: Report1214ForeignIncomeTotals | null,
  rows: ReadonlyArray<Pick<Report1214AmountProto, 'code' | 'amount' | 'source'>>,
  isAttached = false,
): Report1214IssueProto[] {
  if (!totals) {
    return [];
  }
  const issues: Report1214IssueProto[] = [];
  const rowOf = (code: string) => rows.find(row => row.code === code);
  const computedRows = [FOREIGN_INCOME_CODE, FOREIGN_LOSS_CODE]
    .map(rowOf)
    .filter(row => row != null)
    .filter(row => row.source === 'COMPUTED');
  if (totals.awaitsAccountant) {
    for (const { code, amount } of computedRows) {
      issues.push(
        foreignIncomeIssue(
          code,
          REPORT_1214_FOREIGN_INCOME_RULES.foreignIncomeUnconfirmed,
          'warning',
          `Code ${code} is filled with ${amount} from form 1323 of ${year}, and the accountant has not yet confirmed how that form states its amounts. Do not file it before that. To use another amount, set the code in the 1214 profile: 0 leaves it out`,
        ),
      );
    }
  }
  const [computedRow] = computedRows;
  if (computedRow && totals.failedChecks > 0) {
    issues.push(
      foreignIncomeIssue(
        computedRow.code,
        REPORT_1214_FOREIGN_INCOME_RULES.foreignIncomeUnchecked,
        'warning',
        `The amounts from abroad (codes 290 and 299) come from form 1323 of ${year}, and some of its checks fail (${totals.failedChecks}). Look at the Checks tab of form 1323`,
      ),
    );
  }
  const codeNotSet = [FOREIGN_INCOME_CODE, FOREIGN_LOSS_CODE].find(
    code => rowOf(code)?.source !== 'OVERRIDE',
  );
  if (!computedRow && codeNotSet && totals.failedChecks > 0) {
    issues.push(
      foreignIncomeIssue(
        codeNotSet,
        REPORT_1214_FOREIGN_INCOME_RULES.foreignIncomeMissing,
        'warning',
        `Form 1323 of ${year} gives no computed amounts for codes 290 and 299, and some of its checks fail (${totals.failedChecks}), so income or a loss from abroad may be missing. Look at the Checks tab of form 1323, or set both codes in the 1214 profile: 0 leaves a code out`,
      ),
    );
  }
  if (!computedRow && !codeNotSet && isAttached && totals.failedChecks > 0) {
    issues.push(
      foreignIncomeIssue(
        FOREIGN_INCOME_CODE,
        REPORT_1214_FOREIGN_INCOME_RULES.foreignIncomeUnchecked,
        'warning',
        `The file of form 1214 has form 1323 of ${year}, and some of its checks fail (${totals.failedChecks}). Look at the Checks tab of form 1323`,
      ),
    );
  }
  if (rowOf(FOREIGN_LOSS_CODE)?.amount) {
    issues.push(
      foreignIncomeIssue(
        FOREIGN_LOSS_CODE,
        REPORT_1214_FOREIGN_INCOME_RULES.foreignLossOnForm1344,
        'warning',
        'Code 299 states a loss from abroad. The securities losses of form 1344 (code 225) can include the same loss: ask the accountant whether it is stated in both',
      ),
    );
  }
  for (const [code, formTotal] of [
    [FOREIGN_INCOME_CODE, totals.income],
    [FOREIGN_LOSS_CODE, totals.loss],
  ] as const) {
    const total = formTotal ?? (isAttached ? 0 : null);
    const row = rowOf(code);
    if (row?.source === 'OVERRIDE' && total != null && total !== row.amount) {
      issues.push(
        foreignIncomeIssue(
          code,
          REPORT_1214_FOREIGN_INCOME_RULES.foreignIncomeOverridden,
          isAttached ? 'warning' : 'info',
          `Code ${code} is set by hand to ${row.amount}, while form 1323 of ${year} comes to ${total}. The amount set by hand is used: remove it from the 1214 profile to use the computed one`,
        ),
      );
    }
  }
  return issues;
}
