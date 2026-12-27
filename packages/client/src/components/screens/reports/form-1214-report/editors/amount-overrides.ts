import { z } from 'zod';
import type { Report1214AmountOverrideInput } from '../../../../../gql/schema-types.js';
import { t } from '../../../../../i18n/index.js';
import {
  addRowIssues,
  numberToText,
  parsed,
  parseError,
  parseOptionalNumber,
  type ParseResult,
} from './form-values.js';

/**
 * Code 165, the total of the R&D investments: the report computes it from the R&D investments
 * (the form's validation checks it equals their sum), so the editor never offers to override it.
 */
export const RD_TOTAL_CODE = '165';

/** An amount override while it is edited: the code and its amount as text. */
export type AmountOverrideDraft = { code: string; amount: string };

/** A record 1000 amount of the report, as the `amounts` field returns it. */
type ReportAmount = {
  code: string;
  label?: string | null;
  /** The amount the report uses; for a `REGIME` code it is the regime's default. */
  amount?: number;
  /**
   * Where the amount comes from; `REGIME` = filled in from the tax incentive regimes, `DEFAULT` =
   * the code's fixed default.
   */
  source?: string;
  computedAmount?: number | null;
  /** The code's fixed default (072, 081, 122, 162, 263), also when an override replaces it. */
  defaultAmount?: number | null;
};

/** The stored overrides as editor rows, sorted by code. */
export function amountOverrideDraftsFromProfile(
  overrides: ReadonlyArray<{ code: string; amount: number }>,
): AmountOverrideDraft[] {
  return overrides
    .map(override => ({ code: override.code, amount: numberToText(override.amount) }))
    .sort((a, b) => a.code.localeCompare(b.code));
}

/**
 * The amounts editor's rows: one per line of the form that is filled in by hand (`lineCodes`, in
 * the form's order), blank where nothing is stored, then the stored overrides of codes that have
 * no such line, sorted by code. A blank row is no override.
 */
export function amountFormDrafts(
  lineCodes: ReadonlyArray<string>,
  overrides: ReadonlyArray<{ code: string; amount: number }>,
): AmountOverrideDraft[] {
  const stored = new Map(overrides.map(override => [override.code, override.amount]));
  const onForm = new Set(lineCodes);
  return [
    ...lineCodes.map(code => ({ code, amount: numberToText(stored.get(code)) })),
    ...amountOverrideDraftsFromProfile(overrides.filter(override => !onForm.has(override.code))),
  ];
}

/** Where the amount Accounter would use for a line that is not filled in comes from. */
export type AmountReferenceSource = 'COMPUTED' | 'REGIME' | 'DEFAULT';

/** What the report uses for a code that is not filled in, and where it comes from. */
export type ReportAmountHint = {
  amount: number;
  source: AmountReferenceSource;
  label: string | null;
};

/**
 * The amount the report uses for each code that is not filled in: the computed amount, else the
 * tax incentive regime's, else the code's default. A code with none of them has no hint.
 */
export function reportAmountHints(
  amounts: ReadonlyArray<ReportAmount>,
): Map<string, ReportAmountHint> {
  const hints = new Map<string, ReportAmountHint>();
  for (const amount of amounts) {
    const label = amount.label ?? null;
    if (amount.computedAmount != null) {
      hints.set(amount.code, { amount: amount.computedAmount, source: 'COMPUTED', label });
    } else if (amount.source === 'REGIME' && amount.amount !== undefined) {
      hints.set(amount.code, { amount: amount.amount, source: 'REGIME', label });
    } else if (amount.defaultAmount != null) {
      hints.set(amount.code, { amount: amount.defaultAmount, source: 'DEFAULT', label });
    }
  }
  return hints;
}

/**
 * Why `code` cannot get a new override, or `null` when it can. Codes the year's layout does not
 * take, or derives itself, are refused by the server, whose message names the code.
 */
export function newOverrideCodeError(
  code: string,
  drafts: ReadonlyArray<AmountOverrideDraft>,
  /** The codes that have a line on the form. */
  onForm?: ReadonlySet<string>,
): string | null {
  const trimmed = code.trim();
  if (!/^\d{3}$/.test(trimmed)) {
    return t('A record 1000 code is 3 digits, e.g. 018');
  }
  if (trimmed === RD_TOTAL_CODE) {
    return t('Code {code} is the total of the R&D investments: edit the investments instead', {
      code: RD_TOTAL_CODE,
    });
  }
  const existing = drafts.find(draft => draft.code === trimmed);
  if (existing) {
    return onForm?.has(trimmed)
      ? t('Code {code} has a line on the form: fill it in there', { code: trimmed })
      : t('Code {code} already has an override', { code: trimmed });
  }
  if (onForm?.has(trimmed)) {
    return t('Code {code} is set by the report from other parts of the form', { code: trimmed });
  }
  return null;
}

/** Why an override amount cannot be saved, or `null`. Amounts may be negative; 0 is kept. */
export function overrideAmountError(amount: string): string | null {
  return parseOptionalNumber(amount) == null
    ? t('Enter the amount as a number, or remove the override')
    : null;
}

/**
 * Whether what a line is filled in with differs from what the report would use without it. `false`
 * for a blank line, without a hint, or while the text is not a number.
 */
export function amountDiffersFromHint(amount: string, hint: ReportAmountHint | undefined): boolean {
  const value = parseOptionalNumber(amount);
  return hint !== undefined && value != null && value !== hint.amount;
}

/** Why the text of a line cannot be saved, or `null`. A blank line is fine: it has no override. */
export function lineAmountError(amount: string): string | null {
  return parseOptionalNumber(amount) === undefined ? t('Enter a number, or leave it empty') : null;
}

/**
 * The whole `amountOverrides` list to save, from the filled-in rows only (never the computed
 * values), sorted by code. An amount of 0 is kept: it suppresses a code the report would otherwise
 * fill in. A blank row is left out, and an empty list clears every override.
 */
export function buildAmountOverridesInput(
  drafts: ReadonlyArray<AmountOverrideDraft>,
): ParseResult<Report1214AmountOverrideInput[]> {
  const input: Report1214AmountOverrideInput[] = [];
  for (const draft of drafts) {
    const amount = parseOptionalNumber(draft.amount);
    if (amount === undefined) {
      return parseError(
        t('Code {code}: {error}', {
          code: draft.code,
          error: lineAmountError(draft.amount) ?? '',
        }),
      );
    }
    if (amount !== null) {
      input.push({ code: draft.code, amount });
    }
  }
  return parsed(input.sort((a, b) => a.code.localeCompare(b.code)));
}

/** The rows of the amounts editor: see {@link amountFormDrafts}. */
export const amountDraftsSchema = z.array(z.object({ code: z.string(), amount: z.string() }));

/** Adds the error of every row that is not blank or a number to a zod refinement context. */
export function addAmountDraftIssues(
  ctx: Parameters<typeof addRowIssues>[0],
  listPath: string,
  drafts: ReadonlyArray<AmountOverrideDraft>,
): void {
  for (const [index, draft] of drafts.entries()) {
    addRowIssues(ctx, listPath, index, { amount: lineAmountError(draft.amount) ?? undefined });
  }
}
