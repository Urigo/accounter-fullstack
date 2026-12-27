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

/** A row of the amounts editor: a computed code, an overridden one, or both. */
export type AmountEditorRow = {
  code: string;
  label: string | null;
  computedAmount: number | null;
  /**
   * The amount the tax incentive regimes give the code, when nothing computed or overridden sets
   * it (code 018 or 102); `null` otherwise.
   */
  regimeAmount: number | null;
  /** The code's fixed default, also when an override replaces it; `null` for other codes. */
  defaultAmount: number | null;
  /** The override's amount text; `undefined` when the code has no override. */
  override: string | undefined;
  /** Code 165: computed from the R&D investments and not overridable here. */
  readOnly: boolean;
};

export function amountOverrideDraftsFromProfile(
  overrides: ReadonlyArray<{ code: string; amount: number }>,
): AmountOverrideDraft[] {
  return overrides
    .map(override => ({ code: override.code, amount: numberToText(override.amount) }))
    .sort((a, b) => a.code.localeCompare(b.code));
}

/**
 * One row per code that is computed or overridden, sorted by code. The computed values and labels
 * come from the report; whether a code is overridden comes from the drafts, so the rows follow the
 * edits before they are saved.
 */
export function amountEditorRows(
  amounts: ReadonlyArray<ReportAmount>,
  drafts: ReadonlyArray<AmountOverrideDraft>,
): AmountEditorRow[] {
  const rows = new Map<string, AmountEditorRow>();
  for (const amount of amounts) {
    rows.set(amount.code, {
      code: amount.code,
      label: amount.label ?? null,
      computedAmount: amount.computedAmount ?? null,
      regimeAmount:
        amount.source === 'REGIME' && amount.amount !== undefined ? amount.amount : null,
      defaultAmount: amount.defaultAmount ?? null,
      override: undefined,
      readOnly: amount.code === RD_TOTAL_CODE,
    });
  }
  for (const draft of drafts) {
    const row = rows.get(draft.code);
    rows.set(draft.code, {
      code: draft.code,
      label: row?.label ?? null,
      computedAmount: row?.computedAmount ?? null,
      regimeAmount: row?.regimeAmount ?? null,
      defaultAmount: row?.defaultAmount ?? null,
      override: draft.amount,
      readOnly: draft.code === RD_TOTAL_CODE,
    });
  }
  return [...rows.values()].sort((a, b) => a.code.localeCompare(b.code));
}

/** Where the amount Accounter would use without an override comes from. */
export type AmountReferenceSource = 'COMPUTED' | 'REGIME' | 'DEFAULT';

/**
 * The amount the report would use for a row without its override, and where it comes from: the
 * computed amount, else the regime's, else the code's default. `null` when there is none.
 */
export function rowReferenceAmount(
  row: Pick<AmountEditorRow, 'computedAmount' | 'regimeAmount' | 'defaultAmount'>,
): { amount: number; source: AmountReferenceSource } | null {
  if (row.computedAmount !== null) {
    return { amount: row.computedAmount, source: 'COMPUTED' };
  }
  if (row.regimeAmount !== null) {
    return { amount: row.regimeAmount, source: 'REGIME' };
  }
  if (row.defaultAmount !== null) {
    return { amount: row.defaultAmount, source: 'DEFAULT' };
  }
  return null;
}

/**
 * Whether a row's override differs from what the report would use without it (`rowReferenceAmount`).
 * `false` without an override, without a reference amount, or while the override is not a number.
 */
export function overrideDiffersFromReference(
  row: Pick<AmountEditorRow, 'computedAmount' | 'regimeAmount' | 'defaultAmount' | 'override'>,
): boolean {
  if (row.override === undefined) {
    return false;
  }
  const reference = rowReferenceAmount(row);
  const override = parseOptionalNumber(row.override);
  return reference !== null && override != null && override !== reference.amount;
}

/**
 * Why `code` cannot get a new override, or `null` when it can. Codes the year's layout does not
 * take, or derives itself, are refused by the server, whose message names the code.
 */
export function newOverrideCodeError(
  code: string,
  drafts: ReadonlyArray<AmountOverrideDraft>,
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
  if (drafts.some(draft => draft.code === trimmed)) {
    return t('Code {code} already has an override', { code: trimmed });
  }
  return null;
}

/** Adds an override for `code`, keeping the drafts sorted by code. */
export function addAmountOverrideDraft(
  drafts: ReadonlyArray<AmountOverrideDraft>,
  code: string,
  amount: string,
): AmountOverrideDraft[] {
  return [...drafts, { code: code.trim(), amount }].sort((a, b) => a.code.localeCompare(b.code));
}

/** Why an override amount cannot be saved, or `null`. Amounts may be negative; 0 is kept. */
export function overrideAmountError(amount: string): string | null {
  return parseOptionalNumber(amount) == null
    ? t('Enter the amount as a number, or remove the override')
    : null;
}

/**
 * The whole `amountOverrides` list to save, from the overrides only (never the computed values).
 * An amount of 0 is kept: it suppresses a code the report would otherwise fill in. An empty list
 * clears every override.
 */
export function buildAmountOverridesInput(
  drafts: ReadonlyArray<AmountOverrideDraft>,
): ParseResult<Report1214AmountOverrideInput[]> {
  const input: Report1214AmountOverrideInput[] = [];
  for (const draft of drafts) {
    const amount = parseOptionalNumber(draft.amount);
    if (amount == null) {
      return parseError(
        t('Code {code}: {error}', {
          code: draft.code,
          error: overrideAmountError(draft.amount) ?? '',
        }),
      );
    }
    input.push({ code: draft.code, amount });
  }
  return parsed(input);
}

/** The form state of the amounts editor: the overrides, sorted by code. */
export type AmountOverridesFormState = { overrides: AmountOverrideDraft[] };

/** Checks every override amount with {@link overrideAmountError}. */
export const amountOverridesFormSchema = z
  .object({ overrides: z.array(z.object({ code: z.string(), amount: z.string() })) })
  .superRefine((form, ctx) => {
    for (const [index, override] of form.overrides.entries()) {
      addRowIssues(ctx, 'overrides', index, {
        amount: overrideAmountError(override.amount) ?? undefined,
      });
    }
  });

/** Where an override for `code` goes in the sorted list. */
export function overrideInsertIndex(
  drafts: ReadonlyArray<AmountOverrideDraft>,
  code: string,
): number {
  const index = drafts.findIndex(draft => draft.code.localeCompare(code) > 0);
  return index === -1 ? drafts.length : index;
}
