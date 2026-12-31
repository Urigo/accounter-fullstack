import type { Declarations } from '@accounter/opcn1214-generator';
import type { AdminContext } from '../../admin-context/types.js';
import { wholeLoss, type Form1344Result } from '../../report-1344/domain/form-1344.js';
import type { AnnualTaxData } from '../../reports/helpers/annual-tax-data.helper.js';
import { netAmountsByFinancialEntity } from '../../reports/helpers/shaam6111-computation.helper.js';
import type { Report1214IssueProto, Report1214ProfileProto } from '../types.js';

/**
 * The yes/no declarations of form 1214 the books answer by themselves: 862 (a dividend was
 * distributed in the year) and 848 (form 1344, losses carried forward).
 *
 * The books' answer is a default. The profile's stored answer wins over it, and nothing here is
 * written to the stored profile.
 */

/** Rule IDs of the issues raised while applying the books' answers. */
export const REPORT_1214_BOOK_DECLARATION_RULES = {
  /** info: a declaration the profile leaves unset was answered yes from the books. */
  fromBooks: 'accounter.declarations.fromBooks',
  /** warning: a stored answer disagrees with the books. */
  conflict: 'accounter.declarations.booksConflict',
} as const;

/** Why the books show a tax loss that is carried in or forward, in whole shekels. */
export interface CarriedTaxLoss {
  source: 'OPENING_DEFERRED_TAX_ASSET' | 'FORM_6111_LINE_480' | 'LOSS_OF_THE_YEAR' | 'FORM_1344';
  amount: number;
}

/** What the books say about the declarations; `null` where they cannot tell. */
export interface Report1214BookAnswers {
  /** The dividends booked in the year, in whole shekels (0: none). */
  dividendsDistributed: number | null;
  /** The first sign of a carried loss; `'NONE'` when the books show there is none. */
  carriedLoss: CarriedTaxLoss | 'NONE' | null;
}

export const NO_BOOK_ANSWERS: Report1214BookAnswers = Object.freeze({
  dividendsDistributed: null,
  carriedLoss: null,
});

/** What the books' answers are read from. */
type AnswerBooks = Pick<AnnualTaxData, 'year' | 'ledgerByYear'> & {
  taxAmounts: Pick<AnnualTaxData['taxAmounts'], 'taxableLoss'>;
};

/** A net credit − debit amount as a debit balance in whole shekels (never -0). */
const debitBalance = (net: number | undefined): number => Math.round(-(net ?? 0)) || 0;

/**
 * The dividends distributed in the year: the year's net debit of the admin context's dividend
 * category, as line 585 of form 6111 reports them. `null` when no category is set or nothing is
 * booked in the year.
 */
export function dividendsDistributedInYear(
  tax: Pick<AnswerBooks, 'year' | 'ledgerByYear'> | null,
  dividendTaxCategoryId: string | null | undefined,
): number | null {
  const records = tax?.ledgerByYear.get(tax.year);
  if (!dividendTaxCategoryId || !records?.length) {
    return null;
  }
  return Math.max(0, debitBalance(netAmountsByFinancialEntity(records).get(dividendTaxCategoryId)));
}

/**
 * Whether the business has a tax loss carried into the year or out of it. The signs, in order:
 * - the deferred tax asset has a balance before the year: the year-end tax charge books it in a
 *   loss year, and a later profitable year uses it up;
 * - line 480 of the year's form 6111 (losses of earlier years) has a manual amount: nothing
 *   computes the line, so this is how a loss from before the books is known;
 * - the year itself has a taxable loss, a capital loss included, by the tax report.
 *
 * Known limit: the year-end tax charge credits the asset only when the deferred tax expenses
 * category is set too (it reports an error otherwise). Without it, a used-up loss leaves the asset
 * in the books and the answer stays yes, so the message asks the reader to check.
 *
 * `'NONE'` needs books of the year and a deferred tax asset category: without the category a loss
 * of an earlier year would not show, so the answer is `null`.
 */
export function carriedTaxLoss(
  tax: AnswerBooks | null,
  deferredTaxAssetTaxCategoryId: string | null | undefined,
  form6111PriorLosses: number | undefined,
): CarriedTaxLoss | 'NONE' | null {
  if (tax && deferredTaxAssetTaxCategoryId) {
    const recordsBefore = [...tax.ledgerByYear].flatMap(([ledgerYear, records]) =>
      ledgerYear < tax.year ? records : [],
    );
    const amount = debitBalance(
      netAmountsByFinancialEntity(recordsBefore).get(deferredTaxAssetTaxCategoryId),
    );
    if (amount > 0) {
      return { source: 'OPENING_DEFERRED_TAX_ASSET', amount };
    }
  }
  const priorLosses = Math.round(form6111PriorLosses ?? 0);
  if (priorLosses > 0) {
    return { source: 'FORM_6111_LINE_480', amount: priorLosses };
  }
  if (!tax) {
    return null;
  }
  const lossOfYear = wholeLoss(tax.taxAmounts.taxableLoss);
  if (lossOfYear > 0) {
    return { source: 'LOSS_OF_THE_YEAR', amount: lossOfYear };
  }
  return deferredTaxAssetTaxCategoryId && tax.ledgerByYear.get(tax.year)?.length ? 'NONE' : null;
}

/** The losses on the year's form 1344 (row 3): the form is attached whenever it has any. */
function form1344Loss(
  form1344: Pick<Form1344Result, 'required' | 'columns'> | null | undefined,
): CarriedTaxLoss | null {
  return form1344?.required
    ? {
        source: 'FORM_1344',
        amount: form1344.columns.reduce((sum, { total }) => sum + (total ?? 0), 0),
      }
    : null;
}

/**
 * The books' answers for a year. `tax` is `null` when the books were not loaded. Losses typed on
 * form 1344 that the books do not show answer 848 too.
 */
export function report1214BookAnswers({
  tax,
  adminContext,
  form6111Overrides,
  form1344,
}: {
  tax: AnswerBooks | null;
  adminContext: {
    authorities: Pick<AdminContext['authorities'], 'deferredTaxAssetTaxCategoryId'>;
    dividends: Pick<AdminContext['dividends'], 'dividendTaxCategoryId'>;
  } | null;
  /** The manual amounts of the year's form 6111 tax adjustment, by line. */
  form6111Overrides: Readonly<Record<string, number>>;
  /** The year's form 1344; `null` or absent when it was not computed. */
  form1344?: Pick<Form1344Result, 'required' | 'columns'> | null;
}): Report1214BookAnswers {
  const inTheBooks = carriedTaxLoss(
    tax,
    adminContext?.authorities.deferredTaxAssetTaxCategoryId,
    form6111Overrides['480'],
  );
  return {
    dividendsDistributed: dividendsDistributedInYear(
      tax,
      adminContext?.dividends.dividendTaxCategoryId,
    ),
    carriedLoss:
      inTheBooks === null || inTheBooks === 'NONE'
        ? (form1344Loss(form1344) ?? inTheBooks)
        : inTheBooks,
  };
}

/** The books' answers as the yes / no / unknown of each declaration. */
export function bookDeclarationDefaults({
  dividendsDistributed,
  carriedLoss,
}: Report1214BookAnswers): {
  dividendDistributed: boolean | null;
  form1344Attached: boolean | null;
} {
  return {
    dividendDistributed: dividendsDistributed === null ? null : dividendsDistributed > 0,
    form1344Attached: carriedLoss === null ? null : carriedLoss !== 'NONE',
  };
}

// The messages: one whole sentence per case, in functions named as messages, so the test of the
// client's translations finds them.

type MessageCase = 'fromBooks' | 'storedNo' | 'storedYes';

function dividendMessage(
  messageCase: MessageCase,
  { dividendsDistributed }: Report1214BookAnswers,
  year: number,
): string {
  switch (messageCase) {
    case 'fromBooks':
      return `Dividend distributed (862) is set to yes from the books: dividends of ${dividendsDistributed} were booked in ${year}. Answer it in the 1214 profile to override`;
    case 'storedNo':
      return `The 1214 profile says no dividend was distributed (862), but dividends of ${dividendsDistributed} were booked in ${year}. The profile's answer is used`;
    case 'storedYes':
      return `The 1214 profile says a dividend was distributed (862), but the books of ${year} have no dividend. The profile's answer is used`;
  }
}

function carriedLossMessage({ source, amount }: CarriedTaxLoss, year: number): string {
  switch (source) {
    case 'OPENING_DEFERRED_TAX_ASSET':
      return `Form 1344 attached (848) is set to yes from the books: ${year} opens with a deferred tax asset of ${amount} for losses of earlier years. If those losses were already used up, answer no in the 1214 profile`;
    case 'FORM_6111_LINE_480':
      return `Form 1344 attached (848) is set to yes from form 6111 of ${year}, which reports losses of ${amount} from earlier years on line 480. Answer it in the 1214 profile to override`;
    case 'LOSS_OF_THE_YEAR':
      return `Form 1344 attached (848) is set to yes from the books: the tax report of ${year} shows a loss of ${amount} to carry forward. Answer it in the 1214 profile to override`;
    case 'FORM_1344':
      return `Form 1344 attached (848) is set to yes: form 1344 of ${year} has losses of ${amount} that can be offset (row 3). Answer it in the 1214 profile to override`;
  }
}

function form1344Message(
  messageCase: MessageCase,
  { carriedLoss }: Report1214BookAnswers,
  year: number,
): string {
  switch (messageCase) {
    case 'fromBooks':
      // the books say yes only with a loss to name
      return carriedLossMessage(carriedLoss as CarriedTaxLoss, year);
    case 'storedNo':
      if (carriedLoss !== 'NONE' && carriedLoss?.source === 'FORM_1344') {
        return `The 1214 profile says form 1344 is not attached (848), but form 1344 of ${year} has losses. The profile's answer is used`;
      }
      return `The 1214 profile says form 1344 is not attached (848), but the books show a loss carried into ${year} or a loss of the year to carry forward. The profile's answer is used`;
    case 'storedYes':
      return `The 1214 profile says form 1344 is attached (848), but the books show no loss carried into ${year} and no loss of the year. The profile's answer is used`;
  }
}

/**
 * Applies the books' answers to `declarations`, without changing the stored profile (`stored`).
 *
 * - unset in the profile (a stored `null` too): marked when the books say yes, with an info
 *   issue; otherwise left unset, which the file writes as not marked.
 * - set in the profile and different from the books: the stored answer is used and a warning is
 *   raised. Nothing is raised when the books cannot tell.
 */
export function applyBookDeclarationDefaults(
  declarations: Partial<Declarations>,
  stored: Report1214ProfileProto['declarations'],
  answers: Report1214BookAnswers,
  year: number,
): Report1214IssueProto[] {
  const issues: Report1214IssueProto[] = [];
  const defaults = bookDeclarationDefaults(answers);
  const checks = [
    { key: 'dividendDistributed', messageOf: dividendMessage },
    { key: 'form1344Attached', messageOf: form1344Message },
  ] as const;
  for (const { key, messageOf } of checks) {
    const value = stored[key];
    const fromTheBooks = defaults[key];
    const path = `declarations.${key}`;
    if (typeof value !== 'boolean') {
      delete declarations[key];
      if (fromTheBooks) {
        declarations[key] = true;
        issues.push({
          ruleId: REPORT_1214_BOOK_DECLARATION_RULES.fromBooks,
          severity: 'info',
          path,
          message: messageOf('fromBooks', answers, year),
        });
      }
    } else if (fromTheBooks !== null && value !== fromTheBooks) {
      issues.push({
        ruleId: REPORT_1214_BOOK_DECLARATION_RULES.conflict,
        severity: 'warning',
        path,
        message: messageOf(value ? 'storedYes' : 'storedNo', answers, year),
      });
    }
  }
  return issues;
}
