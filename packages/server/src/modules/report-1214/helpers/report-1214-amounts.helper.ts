import {
  getLayout,
  supportedTaxYears,
  type MainFormInputCode,
} from '@accounter/opcn1214-generator';
import type { AnnualTaxData } from '../../reports/helpers/annual-tax-data.helper.js';
import { excessExpensesAddBack } from '../../reports/helpers/shaam6111-computation.helper.js';
import type { Report1214IssueProto, Report1214ProfileProto } from '../types.js';

/** Rule IDs of the mapping issues raised while computing record 1000 amounts. */
export const REPORT_1214_AMOUNT_RULES = {
  /** warning: loading the books or the tax computation failed; only overrides are used. */
  computationFailed: 'accounter.amounts.computationFailed',
  /** warning: a computed amount was not a finite number and was left out (a bug, not user data). */
  computedInvalid: 'accounter.amounts.computedInvalid',
} as const;

/** What the computed amounts are derived from. */
export interface Report1214AmountsData {
  year: number;
  /** The books of the year (`loadAnnualTaxData`); `null` when they were not loaded. */
  tax: AnnualTaxData | null;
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
 * The record 1000 codes Accounter fills in by itself, each with the spec page that names it.
 *
 * A code is listed only when the layout specification (`opcn1214-generator/documentation/
 * specifications/1214-2024.pdf`) states its meaning unambiguously AND Accounter holds exactly that
 * value. The code tables (p.13–20) give most codes no name at all, only a length, so their meaning
 * cannot be verified from the specification; those codes (including the required 018, 081
 * and 263, the tax-rate codes 020/030 and the tax-advance and loss carry-forward amounts) are left
 * to the profile's amount overrides until each mapping is confirmed with the accountant. 081,
 * 263, 122 and 162 get a fixed default meanwhile (`AMOUNT_DEFAULTS`).
 *
 * 094 and 072 are the exceptions, named by the printed form rather than by the specification's
 * code tables. 094 is the turnover without VAT, taken as the year's P&L revenue; that it is the
 * turnover the form asks for is still a question for the accountant. 072 is the excess expenses
 * of the tax adjustment report, the amount form 6111 reports in line 110.
 */
export const CODE_SOURCES: Report1214CodeSources = Object.freeze({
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
} satisfies Report1214CodeSources);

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
