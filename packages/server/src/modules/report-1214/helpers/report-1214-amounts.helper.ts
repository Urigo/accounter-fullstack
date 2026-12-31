import {
  getLayout,
  supportedTaxYears,
  type MainFormInputCode,
} from '@accounter/opcn1214-generator';
import {
  FORM_1344_FIELDS_1214,
  form1344Carried,
  type Form1344Column,
  type Form1344Result,
} from '../../report-1344/domain/form-1344.js';
import type { AnnualTaxData } from '../../reports/helpers/annual-tax-data.helper.js';
import type { SecuritiesAnnualTurnover } from '../../reports/helpers/securities-annual-turnover.helper.js';
import { excessExpensesAddBack } from '../../reports/helpers/shaam6111-computation.helper.js';
import {
  unsummarisedBusinessTripsWarning,
  yearEndBusinessTripsLeftOutWarning,
} from '../../reports/helpers/tax.helper.js';
import type {
  Report1214AmountProto,
  Report1214IssueProto,
  Report1214ProfileProto,
} from '../types.js';
import type { Report1214ForeignIncomeTotals } from './report-1214-foreign-income.helper.js';

/** Rule IDs of the mapping issues raised while computing record 1000 amounts. */
export const REPORT_1214_AMOUNT_RULES = {
  /** warning: loading the books or the tax computation failed; only overrides are used. */
  computationFailed: 'accounter.amounts.computationFailed',
  /** warning: a computed amount was not a finite number and was left out (a bug, not user data). */
  computedInvalid: 'accounter.amounts.computedInvalid',
  /** warning: business trips could not be summarised, so the excess expenses (072) may be too low. */
  excessExpensesIncomplete: 'accounter.amounts.excessExpensesIncomplete',
  excessExpensesYearEndTripsLeftOut: 'accounter.amounts.excessExpensesYearEndTripsLeftOut',
  /** info: the stored override of 072 differs from the excess expenses the books compute. */
  excessExpensesOverridden: 'accounter.amounts.excessExpensesOverridden',
  /** warning: 014 says 012 is greater than 072, and the report's amounts say otherwise. */
  excessAdvancesChoiceConflict: 'accounter.amounts.excessAdvancesChoiceConflict',
} as const;

/** What the computed amounts are derived from. */
export interface Report1214AmountsData {
  year: number;
  /** The books of the year (`loadAnnualTaxData`); `null` when they were not loaded. */
  tax: AnnualTaxData | null;
  /** The year's turnover of traded securities; `null` or absent when it was not loaded. */
  securitiesTurnover?: SecuritiesAnnualTurnover | null;
  /** The totals of the year's form 1323; `null` or absent when they were not loaded. */
  foreignIncome?: Report1214ForeignIncomeTotals | null;
  /** The year's form 1344 (losses carried forward); `null` or absent when it was not computed. */
  form1344?: Form1344Result | null;
  profile: Pick<Report1214ProfileProto, 'rdInvestments'>;
}

interface Report1214CodeSourceBase {
  /** The code's Hebrew name, as the layout specification (1214-2024.pdf) gives it. */
  label: string;
  /** Page of the layout specification that defines the code. */
  specRef: `p.${number}`;
}

/**
 * How Accounter computes one record 1000 code. `requiresTaxData` says whether `compute` reads the
 * books: the books are loaded only when some code needs them, and such a code is computed only
 * when they were loaded, so its `compute` always gets them.
 */
export type Report1214CodeSource = Report1214CodeSourceBase &
  (
    | {
        requiresTaxData: false;
        /** The unrounded amount, or `undefined` when Accounter has no value for the code. */
        compute: (data: Omit<Report1214AmountsData, 'tax'>) => number | undefined;
      }
    | {
        requiresTaxData: true;
        /** The unrounded amount, or `undefined` when Accounter has no value for the code. */
        compute: (data: Report1214AmountsData & { tax: AnnualTaxData }) => number | undefined;
      }
  );

/** A table of code sources (`CODE_SOURCES`, or another one in tests). */
export type Report1214CodeSources = Readonly<
  Partial<Record<MainFormInputCode, Report1214CodeSource>>
>;

/**
 * A field of the losses carried to the next year: row 5 of its column on form 1344, whose last line
 * says which field of form 1214 it is copied to. Nothing when form 1344 has no loss, when row 1 of
 * the column was never typed, or when the column has an error (`form1344Issues` gives the reason).
 */
function carriedLossSource(
  column: Form1344Column,
  label: string,
  specRef: `p.${number}`,
): Report1214CodeSource {
  return {
    label,
    specRef,
    requiresTaxData: false,
    compute: ({ form1344 }) => (form1344?.required ? form1344Carried(form1344)[column] : undefined),
  };
}

/**
 * The record 1000 codes Accounter fills in by itself, each with the spec page that names it.
 *
 * A code is listed only when the layout specification (`opcn1214-generator/documentation/
 * specifications/1214-2024.pdf`) states its meaning unambiguously AND Accounter holds exactly that
 * value. The code tables (p.13–20) give most codes no name at all, only a length, so their meaning
 * cannot be verified from the specification; those codes (including the required 018, 081
 * and 263, the tax-rate codes 020/030 and the tax-advance amounts) are left
 * to the profile's amount overrides until each mapping is confirmed with the accountant. 081,
 * 263, 122 and 162 get a fixed default meanwhile (`AMOUNT_DEFAULTS`).
 *
 * The losses carried to the next year (086, 225, 160, 096, 126, 164, 065) are filled from form 1344:
 * the form itself says which field each of its columns is copied to. The foreign loss (299) has no
 * column there and is left to the profile.
 *
 * 094 and 072 are the exceptions, named by the printed form rather than by the specification's
 * code tables. 094 is the turnover without VAT, taken as the year's P&L revenue; that it is the
 * turnover the form asks for is still a question for the accountant. 072 is the excess expenses
 * of the tax adjustment report, the amount form 6111 reports in line 110.
 */
export const CODE_SOURCES: Report1214CodeSources = Object.freeze({
  // p.13: "סכום מכירות מניירות ערך סחירים, ששודרו ולא שודרו". The year's sales and redemptions of
  // traded securities, before commissions. A year without sales has no amount (0 is not allowed).
  // The printed form names the appendices the amount comes from (1322, 1325, 1326).
  '029': {
    label: 'סכום המכירות מניירות ערך סחירים',
    specRef: 'p.13',
    requiresTaxData: false,
    compute: ({ securitiesTurnover }) => securitiesTurnover?.total,
  },
  // The excess expenses (section 181ב) of the tax adjustment report: the business trips' and the
  // salary excess expenses the tax computation adds back, as form 6111 reports them in line 110
  // (`excessExpensesAddBack`). 0 when there are none: the form requires the code and allows 0.
  '072': {
    label: 'הוצאות עודפות לפי סעיף 181ב',
    specRef: 'p.15',
    requiresTaxData: true,
    compute: ({ tax }) =>
      excessExpensesAddBack({
        businessTripsExcessExpenses: tax.taxAmounts.businessTripsExcessExpensesAmount,
        salaryExcessExpenses: tax.taxAmounts.salaryExcessExpensesAmount,
      }),
  },
  // The turnover without VAT: the year's revenue, the same P&L revenue line the tax computation
  // and form 901א read (`REVENUE_SORT_CODES`). The form's own words for it are the ones printed at
  // declaration 834, which compares it with the form 6111 threshold. A negative revenue is not a
  // turnover: it is left for the profile to set.
  '094': {
    label: 'המחזור מכלל העסקים (ללא מע"מ)',
    specRef: 'p.15',
    requiresTaxData: true,
    compute: ({ tax }) => {
      const revenue = tax.profitLoss.revenue.amount;
      return revenue < 0 ? undefined : revenue;
    },
  },
  // verified p.17: "בחלק טז' – סך השקעות בחברות מו"פ" (part 16: total investments in R&D
  // companies; record 1030 lists them). The generator's main.rd.total rule checks this code
  // against the 1030 records, each rounded to whole shekels, so it is summed the same way.
  '165': {
    label: 'סך השקעות בחברות מו"פ',
    specRef: 'p.17',
    requiresTaxData: false,
    compute: ({ profile }) => {
      if (profile.rdInvestments.length === 0) {
        return undefined;
      }
      return profile.rdInvestments.reduce(
        (sum, { investmentAmount }) =>
          Number.isFinite(investmentAmount) ? sum + Math.round(investmentAmount) : sum,
        0,
      );
    },
  },
  // The totals of form 1323 (appendix D), which names the codes they go to: the income from abroad
  // but capital gains, and the loss from abroad carried to the next year. The code tables of the
  // specification give both only a length. No amount when there is none (0 is not allowed).
  '290': {
    label: 'סה״כ הכנסות חייבות מחו״ל (טופס 1323)',
    specRef: 'p.20',
    requiresTaxData: false,
    compute: ({ foreignIncome }) => foreignIncome?.income ?? undefined,
  },
  '299': {
    label: 'סה״כ הפסד מחו״ל (טופס 1323)',
    specRef: 'p.20',
    requiresTaxData: false,
    compute: ({ foreignIncome }) => foreignIncome?.loss ?? undefined,
  },
  [FORM_1344_FIELDS_1214.OTHER]: carriedLossSource('OTHER', 'הפסד אחר המוגבל בקיזוז', 'p.14'),
  [FORM_1344_FIELDS_1214.BUSINESS]: carriedLossSource('BUSINESS', 'הפסד מעסק', 'p.14'),
  [FORM_1344_FIELDS_1214.REAL_SECURITIES]: carriedLossSource(
    'REAL_SECURITIES',
    'הפסד ריאלי מניירות ערך',
    'p.15',
  ),
  [FORM_1344_FIELDS_1214.BUILDING_RENTAL]: carriedLossSource(
    'BUILDING_RENTAL',
    'הפסד מהשכרת בניין',
    'p.16',
  ),
  [FORM_1344_FIELDS_1214.SECURITIES_UNTIL_2005]: carriedLossSource(
    'SECURITIES_UNTIL_2005',
    'הפסדי הון מניירות ערך נסחרים שנוצרו עד 31.12.2005',
    'p.16',
  ),
  [FORM_1344_FIELDS_1214.TECHNOLOGY_ENTERPRISE]: carriedLossSource(
    'TECHNOLOGY_ENTERPRISE',
    'הפסד ממפעל טכנולוגי',
    'p.17',
  ),
  [FORM_1344_FIELDS_1214.CAPITAL]: carriedLossSource('CAPITAL', 'הפסדי הון', 'p.18'),
} satisfies Report1214CodeSources);

/** The record 1000 code of the excess expenses (section 181ב); see `CODE_SOURCES`. */
export const EXCESS_EXPENSES_CODE = '072';
/** The record 1000 code of the advances paid on excess expenses for the tax year. */
const EXCESS_EXPENSES_ADVANCES_CODE = '012';
/** The record 1000 choice whose values 2 and 12 say that 012 is greater than 072. */
const WITHHOLDING_ABOVE_INCOME_CODE = '014';

/**
 * What a reader of the report should know about the excess expenses (072), now that the books
 * compute them. Pure.
 *
 * - warning: some of the year's business trips could not be summarised, so the computed amount may
 *   be too low. Raised also under an override, which the user may have typed for that reason.
 * - info: a stored override replaces a different computed amount. An override typed while 072 had
 *   no computed amount (a 0, say) would otherwise hide what the books now hold.
 * - warning: 014 says that 012 is greater than 072 (values 2 and 12), and with the amounts the
 *   report uses it is not. 014 is filled by hand, and an answer given while 072 was 0 can be wrong
 *   now. The other direction is not checked: the form does not say when 014 must be answered.
 */
export function excessExpensesIssues(
  year: number,
  tax: AnnualTaxData | null,
  rows: ReadonlyArray<Pick<Report1214AmountProto, 'code' | 'amount' | 'source' | 'computedAmount'>>,
): Report1214IssueProto[] {
  const issues: Report1214IssueProto[] = [];
  const path = `amounts["${EXCESS_EXPENSES_CODE}"]`;
  const row = (code: string) => rows.find(candidate => candidate.code === code);
  const excessExpenses = row(EXCESS_EXPENSES_CODE);

  const unsummarised = unsummarisedBusinessTripsWarning(
    year,
    tax?.taxAmounts.unsummarisedBusinessTrips,
  );
  if (unsummarised && excessExpenses) {
    issues.push({
      ruleId: REPORT_1214_AMOUNT_RULES.excessExpensesIncomplete,
      severity: 'warning',
      path,
      code: EXCESS_EXPENSES_CODE,
      message: unsummarised,
    });
  }
  const leftOut = yearEndBusinessTripsLeftOutWarning(
    year,
    tax?.taxAmounts.yearEndBusinessTripsLeftOut,
  );
  if (leftOut && excessExpenses) {
    issues.push({
      ruleId: REPORT_1214_AMOUNT_RULES.excessExpensesYearEndTripsLeftOut,
      severity: 'warning',
      path,
      code: EXCESS_EXPENSES_CODE,
      message: leftOut,
    });
  }

  if (
    excessExpenses?.source === 'OVERRIDE' &&
    excessExpenses.computedAmount != null &&
    excessExpenses.computedAmount !== excessExpenses.amount
  ) {
    issues.push({
      ruleId: REPORT_1214_AMOUNT_RULES.excessExpensesOverridden,
      severity: 'info',
      path,
      code: EXCESS_EXPENSES_CODE,
      message: `Code 072 (excess expenses) is set by hand to ${excessExpenses.amount}, while the tax adjustment report computes ${excessExpenses.computedAmount}. The amount set by hand is used: remove it from the 1214 profile to use the computed one`,
    });
  }

  const choice = row(WITHHOLDING_ABOVE_INCOME_CODE)?.amount;
  const advances = row(EXCESS_EXPENSES_ADVANCES_CODE)?.amount ?? 0;
  if (excessExpenses && (choice === 2 || choice === 12) && advances <= excessExpenses.amount) {
    issues.push({
      ruleId: REPORT_1214_AMOUNT_RULES.excessAdvancesChoiceConflict,
      severity: 'warning',
      path: `amounts["${WITHHOLDING_ABOVE_INCOME_CODE}"]`,
      code: WITHHOLDING_ABOVE_INCOME_CODE,
      message: `Code 014 is set to ${choice}, which says that the advances on excess expenses (code 012) are greater than the excess expenses (code 072), but code 012 is ${advances} and code 072 is ${excessExpenses.amount}. Check codes 012, 014 and 072 in the 1214 profile`,
    });
  }
  return issues;
}

/** Whether any code computed for `year` needs the books (`loadAnnualTaxData`). */
export function codeSourcesNeedTaxData(
  year: number,
  sources: Report1214CodeSources = CODE_SOURCES,
): boolean {
  const inputCodes = layoutInputCodes(year);
  return Object.entries(sources).some(
    ([code, source]) => source?.requiresTaxData && inputCodes?.has(code),
  );
}

/** The record 1000 input (non-derived) codes of `year`, with whether each allows 0. */
function layoutInputCodes(year: number): Map<string, { zeroAllowed: boolean }> | null {
  if (!supportedTaxYears().includes(year)) {
    return null;
  }
  return new Map(
    getLayout(year)
      .records['1000'].codes.filter(def => !def.derived)
      .map(def => [def.code, { zeroAllowed: def.zeroAllowed }]),
  );
}

/**
 * The record 1000 amounts Accounter computes for a tax year (see `CODE_SOURCES`), rounded to whole
 * shekels. Pure.
 *
 * - A code without a value (`compute` returns `undefined`, or needs the books while `tax` is
 *   `null`) is left out.
 * - 0 is kept only for a code the layout allows 0 in; the generator drops other zeros anyway.
 * - A code the year's layout lacks or derives is never computed.
 * - A non-finite result is left out with a `computedInvalid` warning.
 */
export function computeMainFormAmounts(
  data: Report1214AmountsData,
  sources: Report1214CodeSources = CODE_SOURCES,
): {
  amounts: Partial<Record<MainFormInputCode, number>>;
  issues: Report1214IssueProto[];
} {
  const amounts: Partial<Record<MainFormInputCode, number>> = {};
  const issues: Report1214IssueProto[] = [];
  const inputCodes = layoutInputCodes(data.year);
  if (!inputCodes) {
    return { amounts, issues };
  }
  for (const [code, source] of Object.entries(sources)) {
    const layoutCode = inputCodes.get(code);
    if (!source || !layoutCode) {
      continue;
    }
    let value: number | undefined;
    if (source.requiresTaxData) {
      const { tax } = data;
      if (!tax) {
        continue;
      }
      value = source.compute({ ...data, tax });
    } else {
      value = source.compute(data);
    }
    if (value === undefined) {
      continue;
    }
    if (!Number.isFinite(value)) {
      issues.push({
        ruleId: REPORT_1214_AMOUNT_RULES.computedInvalid,
        severity: 'warning',
        path: `amounts["${code}"]`,
        code,
        message: `The computed amount of code ${code} (${source.label}) is not a number and was left out: set it in the 1214 profile`,
      });
      continue;
    }
    const rounded = Math.round(value) || 0; // no -0
    if (rounded === 0 && !layoutCode.zeroAllowed) {
      continue;
    }
    amounts[code as MainFormInputCode] = rounded;
  }
  return { amounts, issues };
}
