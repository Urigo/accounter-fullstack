import {
  getLayout,
  supportedTaxYears,
  type MainFormInputCode,
} from '@accounter/opcn1214-generator';
import type { AnnualTaxData } from '../../reports/helpers/annual-tax-data.helper.js';
import { statutoryTaxRatesOf } from '../../tax-incentives/helpers/tax-incentive-rates.js';
import type {
  TaxIncentiveRegimeProto,
  TaxIncentiveRegimeType,
  TaxIncentivesDerivation,
} from '../../tax-incentives/types.js';
import type { Report1214IssueProto, Report1214ProfileProto } from '../types.js';
import type { Report1214DividendsSummary } from './report-1214-dividends.helper.js';

/** Rule IDs of the mapping issues raised while computing record 1000 amounts. */
export const REPORT_1214_AMOUNT_RULES = {
  /** warning: the amounts that need the books were not computed (the message says why). */
  computationSkipped: 'accounter.amounts.computationSkipped',
  /** warning: loading the books or the tax computation failed; only overrides are used. */
  computationFailed: 'accounter.amounts.computationFailed',
  /** warning: a computed amount was not a finite number and was left out (a bug, not user data). */
  computedInvalid: 'accounter.amounts.computedInvalid',
  /** warning: the books show a taxable loss, so no taxable income code is filled. */
  taxableLoss: 'accounter.amounts.taxableLoss',
  /** warning: the taxable income taxed at a reduced rate matches no single code of the form. */
  incomeCodeUnresolved: 'accounter.amounts.incomeCodeUnresolved',
  /** info: a computed amount is a default or an assumption to confirm before filing. */
  toConfirm: 'accounter.amounts.toConfirm',
} as const;

/** What the computed amounts are derived from. */
export interface Report1214AmountsData {
  year: number;
  /** The books of the year (`loadAnnualTaxData`); `null` when they were not loaded. */
  tax: AnnualTaxData | null;
  profile: Pick<Report1214ProfileProto, 'rdInvestments'> &
    Partial<Pick<Report1214ProfileProto, 'declarations'>>;
  /**
   * What the owner's tax incentive regimes say about the year (`taxIncentivesForYear`): which code
   * the reduced-rate income goes to. Absent or `null`: no regime information.
   */
  taxIncentives?: TaxIncentivesDerivation | null;
  /** The dividends the owner distributed in the year; absent or `null` when there were none. */
  dividends?: Report1214DividendsSummary | null;
}

/** The taxable income of the year by the record 1000 code it is reported in. */
export interface Report1214TaxableIncome {
  amounts: Partial<Record<MainFormInputCode, number>>;
  issues: Report1214IssueProto[];
}

/**
 * A computed amount that is a default or rests on an assumption: the note becomes an INFO issue
 * on the code, shown only while the profile does not override the code.
 */
export interface Report1214NotedAmount {
  amount: number;
  note: string;
}

type ComputedValue = number | Report1214NotedAmount | undefined;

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
        compute: (data: Omit<Report1214AmountsData, 'tax'>) => ComputedValue;
      }
    | {
        requiresTaxData: true;
        /**
         * The unrounded amount, or `undefined` when Accounter has no value for the code. `income()`
         * is the year's taxable income by code (`taxableIncomeByCode`), computed once per report,
         * on the first call.
         */
        compute: (
          data: Report1214AmountsData & {
            tax: AnnualTaxData;
            income: () => Report1214TaxableIncome;
          },
        ) => ComputedValue;
      }
  );

/** A table of code sources (`CODE_SOURCES`, or another one in tests). */
export type Report1214CodeSources = Readonly<
  Partial<Record<MainFormInputCode, Report1214CodeSource>>
>;

/** Rounds to 4 decimals, so a stored rate (`0.075`) and a statutory percent (`7.5`) compare. */
function sameRate(rateFraction: number, ratePercent: number): boolean {
  return Math.abs(rateFraction * 100 - ratePercent) < 1e-4;
}

/**
 * The form 1214 part ו code of the income a regime taxes at its reduced rate, by its development
 * area (part ו of the form: "מפעל מועדף" 039 / 040, "מפעל טכנולוגי" 151 / 152 / 163). `null` for a
 * regime or area the form reports elsewhere or splits (a special preferred enterprise, the legacy
 * regimes, a distributed enterprise): those are left to the profile.
 */
function reducedRateIncomeCode(
  regime: TaxIncentiveRegimeType,
  area: TaxIncentiveRegimeProto['developmentArea'],
): MainFormInputCode | null {
  if (area === 'DISTRIBUTED') {
    return null;
  }
  const areaA = area === 'AREA_A';
  switch (regime) {
    case 'PREFERRED_ENTERPRISE':
      return areaA ? '039' : '040';
    case 'PREFERRED_TECHNOLOGY_ENTERPRISE':
      return areaA ? '151' : '152';
    case 'SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE':
      return '163';
    default:
      return null;
  }
}

function amountIssue(
  ruleId: string,
  severity: Report1214IssueProto['severity'],
  message: string,
  code?: string,
): Report1214IssueProto {
  return {
    ruleId,
    severity,
    path: code ? `amounts["${code}"]` : 'amounts',
    message,
    ...(code ? { code } : {}),
  };
}

/**
 * The year's taxable income by the part ו code it is reported in, from the tax computation of the
 * books (`calculateTaxAmounts`, the same figures as the tax adjustment report):
 *
 * - The income taxed at the regular rate (sort code 991, `specialTaxableIncome`) goes to 020.
 * - The rest of the taxable income (`taxableIncomeAmount`) is taxed at the year's rate
 *   (`taxRate`). At the regular rate it goes to 020 as well. At a reduced rate it goes to the code
 *   of the active regime whose statutory rate is that rate (`reducedRateIncomeCode`); when no
 *   regime, or regimes of different codes, have that rate, it is left out with a warning.
 * - A taxable loss (either part, or both) fills no code: the loss codes and the order of offsetting
 *   are left to the profile, with a warning.
 */
export function taxableIncomeByCode(
  tax: AnnualTaxData,
  taxIncentives: TaxIncentivesDerivation | null | undefined,
  year: number,
): Report1214TaxableIncome {
  const { taxableIncomeAmount, taxRate, specialTaxableIncome, specialTaxRate, taxableLoss } =
    tax.taxAmounts;
  const special = specialTaxableIncome.amount;
  const amounts: Partial<Record<MainFormInputCode, number>> = {};
  if (taxableIncomeAmount < 0 || special < 0 || taxableLoss > 0) {
    return {
      amounts,
      issues: [
        amountIssue(
          REPORT_1214_AMOUNT_RULES.taxableLoss,
          'warning',
          `The books of ${year} show a taxable loss, so no taxable income code (020, 039, 040, 151, 152, 163) was filled: set the income and loss codes in the 1214 profile`,
        ),
      ],
    };
  }
  const issues: Report1214IssueProto[] = [];
  const add = (code: MainFormInputCode, amount: number) => {
    if (amount > 0) {
      amounts[code] = (amounts[code] ?? 0) + amount;
    }
  };
  add('020', special);
  if (taxableIncomeAmount > 0) {
    if (sameRate(taxRate, specialTaxRate * 100)) {
      add('020', taxableIncomeAmount);
    } else {
      const codes = new Set(
        (taxIncentives?.activeRegimes ?? [])
          .filter(regime =>
            statutoryTaxRatesOf(regime.regime, regime.developmentArea, year).some(rate =>
              sameRate(taxRate, rate),
            ),
          )
          .map(regime => reducedRateIncomeCode(regime.regime, regime.developmentArea)),
      );
      const [code] = codes;
      if (codes.size === 1 && code) {
        add(code, taxableIncomeAmount);
      } else {
        issues.push(
          amountIssue(
            REPORT_1214_AMOUNT_RULES.incomeCodeUnresolved,
            'warning',
            codes.size === 0
              ? `The taxable income of ${year} is taxed at ${taxRate * 100}%, which no active tax incentive regime of the business has: check the regimes, or set the income code (039, 040, 151, 152, 163 or another) in the 1214 profile`
              : `The taxable income of ${year} is taxed at ${taxRate * 100}%, which does not tell one income code: set it (039, 040, 151, 152, 163 or another) in the 1214 profile`,
          ),
        );
      }
    }
  }
  return { amounts, issues };
}

/** A code source that reads its amount from the taxable income by code. */
function taxableIncomeSource(
  code: MainFormInputCode,
  label: string,
  specRef: `p.${number}`,
): Report1214CodeSource {
  return {
    label,
    specRef,
    requiresTaxData: true,
    compute: ({ income }) => income().amounts[code],
  };
}

/** Declaration value → enum code: `undefined` while the declaration is unanswered. */
function fromDeclaration(value: boolean | undefined, yes: number, no: number): number | undefined {
  return typeof value === 'boolean' ? (value ? yes : no) : undefined;
}

/** The regimes whose profits a dividend of code 149 can come from (preferred or technological). */
function hasPreferredOrTechnologyRegime(taxIncentives: TaxIncentivesDerivation | null | undefined) {
  return taxIncentives?.requiresForm973 === true;
}

/**
 * The record 1000 codes Accounter fills in by itself, each with the page of the layout
 * specification (`opcn1214-generator/documentation/specifications/1214-2024.pdf`) that defines it.
 * Where the code tables give a code no name, its meaning is the field of the printed form 1214 it
 * is printed next to (part ו for the income codes, part טו for 094, part טז for 072 / 081, part יז
 * for the dividend codes, the office box for 122 / 162 / 263).
 *
 * Sources:
 * - The books (`requiresTaxData`): turnover (094) is the revenue of the profit and loss report;
 *   the income codes are the taxable income of the tax adjustment computation, by rate and regime
 *   (`taxableIncomeByCode`).
 * - The stored dividends (141, 142, 143, 149) and the profile's declarations (122, 162, 263).
 * - 072 and 081 are required and may be 0: they default to 0 with a note to confirm, as Accounter
 *   holds neither the excess expenses of form 1227 nor the section 175(ג) payments.
 *
 * Every computed amount is replaced by the profile's override of its code.
 */
export const CODE_SOURCES: Report1214CodeSources = Object.freeze({
  // part ו: income at the regular rate (23%), and at the reduced rates of the regimes
  '020': taxableIncomeSource('020', 'הכנסה חייבת רגילה (שיעור מס רגיל)', 'p.13'),
  '039': taxableIncomeSource('039', 'מפעל מועדף - אזור פיתוח א', 'p.14'),
  '040': taxableIncomeSource('040', 'מפעל מועדף - אזור אחר', 'p.14'),
  '151': taxableIncomeSource('151', 'מפעל טכנולוגי - אזור פיתוח א', 'p.16'),
  '152': taxableIncomeSource('152', 'מפעל טכנולוגי - אזור אחר', 'p.16'),
  '163': taxableIncomeSource('163', 'מפעל טכנולוגי - מועדף מיוחד', 'p.17'),
  // part טו: turnover without VAT, the revenue of the profit and loss report
  '094': {
    label: 'מחזור (ללא מע"מ)',
    specRef: 'p.15',
    requiresTaxData: true,
    compute: ({ tax }) => tax.profitLoss.revenue.amount,
  },
  // part טז: required, may be 0
  '072': {
    label: 'הוצאות עודפות',
    specRef: 'p.15',
    requiresTaxData: false,
    compute: () => ({
      amount: 0,
      note: 'Code 072 (excess expenses) is set to 0: Accounter does not compute it. Confirm it, or set it in the 1214 profile',
    }),
  },
  '081': {
    label: 'תשלומים לבעלי שליטה לפי סעיף 175(ג)',
    specRef: 'p.15',
    requiresTaxData: false,
    compute: () => ({
      amount: 0,
      note: 'Code 081 (payments to controlling shareholders under section 175(ג)) is set to 0: Accounter does not compute it. Confirm it, or set it in the 1214 profile',
    }),
  },
  // part יז: dividends distributed in the year
  '141': {
    label: 'מספר חלוקות',
    specRef: 'p.16',
    requiresTaxData: false,
    compute: ({ dividends }) => dividends?.distributions,
  },
  '142': {
    label: 'סה"כ דיבידנד שחולק',
    specRef: 'p.16',
    requiresTaxData: false,
    compute: ({ dividends }) => dividends?.gross,
  },
  '143': {
    label: 'סה"כ סכום שנוכה במקור',
    specRef: 'p.16',
    requiresTaxData: false,
    compute: ({ dividends }) => dividends?.withheld,
  },
  '149': {
    label: 'דיבידנד שחולק ממפעל מועדף/טכנולוגי',
    specRef: 'p.16',
    requiresTaxData: false,
    compute: ({ dividends, taxIncentives }) =>
      dividends && hasPreferredOrTechnologyRegime(taxIncentives)
        ? {
            amount: dividends.gross,
            note: 'Code 149 is set to the whole dividend of the year, as a preferred or technological enterprise regime is active: confirm it was distributed from that enterprise’s profits, or set it in the 1214 profile',
          }
        : undefined,
  },
  // office box: from the profile's declarations
  '122': {
    label: 'הוגש טופס 1227 (עודפות)',
    specRef: 'p.16',
    requiresTaxData: false,
    compute: ({ profile }) => fromDeclaration(profile.declarations?.requestsAdvancePayments, 1, 2),
  },
  '162': {
    label: 'קבוצה רב לאומית',
    specRef: 'p.17',
    requiresTaxData: false,
    compute: ({ profile }) => fromDeclaration(profile.declarations?.partOfMultinationalGroup, 1, 9),
  },
  '263': {
    label: 'פעולה חייבת בדיווח / עסקאות סעיף 85א',
    specRef: 'p.18',
    requiresTaxData: false,
    compute: ({ profile }) => {
      const planning = profile.declarations?.hasTaxPlanningAction;
      const relatedParty = profile.declarations?.hadRelatedPartyTransactions;
      if (typeof planning !== 'boolean' || typeof relatedParty !== 'boolean') {
        return undefined;
      }
      if (planning && relatedParty) {
        return 3;
      }
      return planning ? 1 : relatedParty ? 2 : 9;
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
 * - A noted amount (`Report1214NotedAmount`) raises a `toConfirm` INFO issue on its code; the
 *   caller drops it when the profile overrides the code.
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
  // the taxable income by code, computed once (and its issues raised once) when a code needs it
  let income: Report1214TaxableIncome | undefined;
  const incomeOf = (tax: AnnualTaxData): Report1214TaxableIncome => {
    if (!income) {
      income = taxableIncomeByCode(tax, data.taxIncentives, data.year);
      issues.push(...income.issues);
    }
    return income;
  };
  for (const [code, source] of Object.entries(sources)) {
    const layoutCode = inputCodes.get(code);
    if (!source || !layoutCode) {
      continue;
    }
    let computed: ComputedValue;
    if (source.requiresTaxData) {
      const { tax } = data;
      if (!tax) {
        continue;
      }
      computed = source.compute({ ...data, tax, income: () => incomeOf(tax) });
    } else {
      computed = source.compute(data);
    }
    if (computed === undefined) {
      continue;
    }
    const value = typeof computed === 'number' ? computed : computed.amount;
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
    if (typeof computed !== 'number') {
      issues.push(amountIssue(REPORT_1214_AMOUNT_RULES.toConfirm, 'info', computed.note, code));
    }
  }
  return { amounts, issues };
}
