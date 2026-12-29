import {
  getLayout,
  supportedTaxYears,
  type Declarations,
  type MainFormInputCode,
} from '@accounter/opcn1214-generator';
import type {
  Report1214AmountProto,
  Report1214IssueProto,
  Report1214ProfileProto,
} from '../types.js';
import { amountOverrideCodes } from './report-1214-profile.helper.js';

/**
 * Defaults of form 1214 values the profile no longer has to type in: record 1000 codes with a fixed
 * value for a company in none of the situations the code describes, and declaration 834 (the
 * obligation to file form 6111), which follows from the turnover (code 094).
 *
 * A default is the last resort: a computed amount, a tax incentive regime default and the profile's
 * override all win over it. Nothing here is written to the stored profile.
 */

/** Rule IDs of the issues raised while applying the defaults. */
export const REPORT_1214_DEFAULT_RULES = {
  /** info: amounts took their defaults, which the accountant has yet to confirm. */
  defaultUsed: 'accounter.amounts.defaultUsed',
  /** info: a stored amount override differs from the code's default. */
  overrideDiffersFromDefault: 'accounter.amounts.overrideDiffersFromDefault',
  /** info: declaration 834 was left unset in the profile and was set from the turnover. */
  form6111ObligationFromTurnover: 'accounter.declarations.form6111ObligationFromTurnover',
  /** warning: the stored declaration 834 disagrees with the turnover. */
  form6111ObligationConflict: 'accounter.declarations.form6111ObligationConflict',
  excessExpensesOnForm6111: 'accounter.amounts.excessExpensesOnForm6111',
} as const;

/** The record 1000 code of the turnover (without VAT); see `CODE_SOURCES`. */
export const TURNOVER_CODE = '094';

/** A record 1000 code's default and why it is the default. */
export interface Report1214AmountDefault {
  /** The amount; 122, 162 and 263 take their no / not-applicable value (2 / 9 / 9). */
  amount: number;
  /**
   * Whether an override that differs from the default is noted (info). True for the codes the
   * books would fill if they held anything for them; false for codes the profile overrides
   * whenever their situation applies.
   */
  noteOverride: boolean;
}

/**
 * The record 1000 codes with a default, used when nothing computes, regime-fills or overrides them.
 *
 * - 072 is 0 only while the books are not loaded: otherwise it is computed from the excess expenses
 *   of the tax adjustment report (`CODE_SOURCES`), so an override of it is not noted here.
 * - 081 is 0: the form allows 0, and nothing in the books maps to it. The rule behind it is still a
 *   question for the accountant, so it stays a default with an override, not a computed value.
 * - 263, 122 and 162 take their "not applicable" value (9 / 2 / 9), what a company in none of the
 *   situations they describe files. Filling them from the declarations they summarise waits for the
 *   accountant to confirm each mapping. 273 needs nothing: the generator derives it from 1029 and
 *   1030.
 */
export const AMOUNT_DEFAULTS: Readonly<
  Partial<Record<MainFormInputCode, Report1214AmountDefault>>
> = Object.freeze({
  '072': { amount: 0, noteOverride: false },
  '081': { amount: 0, noteOverride: true },
  '122': { amount: 2, noteOverride: false },
  '162': { amount: 9, noteOverride: false },
  '263': { amount: 9, noteOverride: false },
});

/** The defaults of the codes the year's layout takes as input, by code. */
export function amountDefaultsFor(year: number): Record<string, number> {
  const { inputCodes } = amountOverrideCodes(year);
  return Object.fromEntries(
    Object.entries(AMOUNT_DEFAULTS)
      .filter(([code]) => inputCodes.has(code))
      .map(([code, entry]) => [code, entry!.amount]),
  );
}

/**
 * An info issue for each stored override that differs from its code's default, for the codes whose
 * default is noted (`noteOverride`): a non-zero 081 is visible before filing. Overrides of
 * codes the year's layout does not take are left to the other checks.
 */
export function checkAmountOverridesAgainstDefaults(
  storedOverrides: Report1214ProfileProto['amountOverrides'],
  year: number,
): Report1214IssueProto[] {
  const defaults = amountDefaultsFor(year);
  const issues: Report1214IssueProto[] = [];
  for (const [code, amount] of Object.entries(storedOverrides)) {
    const entry = AMOUNT_DEFAULTS[code as MainFormInputCode];
    if (
      typeof amount !== 'number' ||
      !entry?.noteOverride ||
      !Object.hasOwn(defaults, code) ||
      amount === entry.amount
    ) {
      continue;
    }
    issues.push({
      ruleId: REPORT_1214_DEFAULT_RULES.overrideDiffersFromDefault,
      severity: 'info',
      path: `amounts["${code}"]`,
      code,
      // only the codes nothing in the books maps to note an override (`noteOverride`)
      message: `Code ${code} is set by hand to ${amount}; its default is ${entry.amount}, as nothing in the books maps to it. Check it before filing`,
    });
  }
  return issues;
}

/**
 * One info issue naming the amounts the report took from their defaults (`source` DEFAULT), or
 * none. The rule behind each default is still a question for the accountant, and a default fills
 * a code the form requires (263) that would otherwise be reported missing, so the user sees them.
 */
export function defaultAmountIssues(
  rows: ReadonlyArray<Pick<Report1214AmountProto, 'code' | 'amount' | 'source'>>,
): Report1214IssueProto[] {
  const defaulted = rows.filter(row => row.source === 'DEFAULT');
  const [first] = defaulted;
  if (!first) {
    return [];
  }
  const issue = { ruleId: REPORT_1214_DEFAULT_RULES.defaultUsed, severity: 'info' as const };
  if (defaulted.length === 1) {
    return [
      {
        ...issue,
        path: `amounts["${first.code}"]`,
        code: first.code,
        message: `Code ${first.code} is not set and takes its default of ${first.amount}, which the accountant has yet to confirm. Set it in the 1214 profile if it does not apply`,
      },
    ];
  }
  const list = defaulted.map(({ code, amount }) => `${code} = ${amount}`).join(', ');
  return [
    {
      ...issue,
      path: 'amounts',
      message: `Codes ${list} are not set and take their defaults, which the accountant has yet to confirm. Set them in the 1214 profile if they do not apply`,
    },
  ];
}

/**
 * The turnover (₪, without VAT) above which a company must file form 6111 in a tax year, as form
 * 1214 of that year prints it next to declaration 834. The tax authority sets it and it is the
 * same for every company, so it is a property of the year's form layout in
 * `@accounter/opcn1214-generator`, not data of a business. `undefined` for a year the generator has
 * no layout of: there is no form of that year to print one.
 */
export function form6111TurnoverThreshold(year: number): number | undefined {
  return supportedTaxYears().includes(year) ? getLayout(year).form6111TurnoverThreshold : undefined;
}

type Form6111Obligation = NonNullable<Declarations['form6111Obligation']>;

/**
 * Declaration 834 from the turnover: above the year's threshold the company must file form 6111.
 * `undefined` when the year has no known threshold or the turnover is unknown.
 */
export function form6111ObligationFromTurnover(
  turnover: number | undefined,
  year: number,
): Extract<Form6111Obligation, 'obliged' | 'notObliged'> | undefined {
  const threshold = form6111TurnoverThreshold(year);
  if (threshold === undefined || turnover === undefined || !Number.isFinite(turnover)) {
    return undefined;
  }
  return turnover > threshold ? 'obliged' : 'notObliged';
}

/**
 * Applies the turnover default to declaration 834 (`form6111Obligation`), without changing the
 * stored profile. `turnover` is the amount the report uses for code 094 (the override when there
 * is one, else the computed one).
 *
 * - unset in the profile: set from the turnover, with an info issue. With no turnover (the books
 *   were not loaded, or the year has no threshold) it stays unset.
 * - set to "obliged" or "not obliged" and different from the turnover: the stored value is kept as
 *   an override and a warning is raised.
 * - set to "not relevant": kept, nothing to compare.
 */
export function applyForm6111ObligationDefault(
  declarations: Partial<Declarations>,
  turnover: number | undefined,
  year: number,
): Report1214IssueProto[] {
  const fromTurnover = form6111ObligationFromTurnover(turnover, year);
  if (fromTurnover === undefined) {
    return [];
  }
  const threshold = form6111TurnoverThreshold(year)!;
  const stored = declarations.form6111Obligation;
  if (stored == null) {
    declarations.form6111Obligation = fromTurnover;
    return [
      {
        ruleId: REPORT_1214_DEFAULT_RULES.form6111ObligationFromTurnover,
        severity: 'info',
        path: 'declarations.form6111Obligation',
        // one whole sentence per case, for the translations of the client
        message:
          fromTurnover === 'obliged'
            ? `Form 6111 obligation (834) is set from the turnover: the turnover (code ${TURNOVER_CODE}) of ${turnover} is above the ${year} threshold of ${threshold}, so the company must file form 6111. Answer it in the 1214 profile to override`
            : `Form 6111 obligation (834) is set from the turnover: the turnover (code ${TURNOVER_CODE}) of ${turnover} is not above the ${year} threshold of ${threshold}, so the company need not file form 6111. Answer it in the 1214 profile to override`,
      },
    ];
  }
  if (stored !== 'notRelevant' && stored !== fromTurnover) {
    return [
      {
        ruleId: REPORT_1214_DEFAULT_RULES.form6111ObligationConflict,
        severity: 'warning',
        path: 'declarations.form6111Obligation',
        message:
          stored === 'obliged'
            ? `The 1214 profile says the company must file form 6111 (834), but the turnover (code ${TURNOVER_CODE}) of ${turnover} is not above the ${year} threshold of ${threshold}. The profile's answer is used`
            : `The 1214 profile says the company need not file form 6111 (834), but the turnover (code ${TURNOVER_CODE}) of ${turnover} is above the ${year} threshold of ${threshold}. The profile's answer is used`,
      },
    ];
  }
  return [];
}

/**
 * Form 6111 reports the same excess expenses on line 110 of its tax adjustment. Nothing ties the
 * two forms once either has a manual amount, so an amount in code 072 asks whoever files them to
 * compare. `excessExpenses`: the amount the report uses for code 072.
 */
export function excessExpensesOnForm6111Issues(
  excessExpenses: number | undefined,
): Report1214IssueProto[] {
  if (!excessExpenses) {
    return [];
  }
  return [
    {
      ruleId: REPORT_1214_DEFAULT_RULES.excessExpensesOnForm6111,
      severity: 'warning',
      path: 'amounts["072"]',
      code: '072',
      message: `Code 072 reports excess expenses of ${excessExpenses}. Check that line 110 of form 6111 (the tax adjustment) reports the same amount`,
    },
  ];
}
