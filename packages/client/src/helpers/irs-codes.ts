import {
  BALANCE_SHEET_CODE_NAMES,
  BALANCE_SHEET_SUMMARY_CODES,
  PROFIT_LOSS_CODE_NAMES,
  PROFIT_LOSS_SUMMARY_CODES,
  TAX_ADJUSTMENT_CODE_NAMES,
  TAX_ADJUSTMENT_SUMMARY_CODES,
} from '@accounter/shaam6111-generator/code-names';
import { t } from '../i18n/index.js';

export type IrsCodeOption = {
  /** The numeric IRS code, as a string (the value a select works with). */
  value: string;
  /** `name (code)`, e.g. `שקלים (7110)`. Searching it matches both the name and the code. */
  label: string;
  /** The SHAAM 6111 report section the code belongs to. */
  description: string;
};

const IRS_CODE_SECTIONS: ReadonlyArray<{ section: string; names: Record<number, string> }> = [
  { section: t('Tax adjustment'), names: TAX_ADJUSTMENT_CODE_NAMES },
  { section: t('Profit & loss'), names: PROFIT_LOSS_CODE_NAMES },
  { section: t('Balance sheet'), names: BALANCE_SHEET_CODE_NAMES },
];

// The three lists use disjoint code ranges (tax adjustment 100–600, profit & loss 1000–6666,
// balance sheet 7000–9999), so they merge into one flat list keyed by code.
const IRS_CODE_NAMES = new Map<number, { name: string; section: string }>();
for (const { section, names } of IRS_CODE_SECTIONS) {
  for (const [code, name] of Object.entries(names)) {
    IRS_CODE_NAMES.set(Number(code), { name, section });
  }
}

// Summary codes (totals and subtotals) are computed from other codes when the report is built, so
// no sort code or financial entity may be assigned to one directly.
const IRS_SUMMARY_CODES: ReadonlySet<number> = new Set<number>([
  ...TAX_ADJUSTMENT_SUMMARY_CODES,
  ...PROFIT_LOSS_SUMMARY_CODES,
  ...BALANCE_SHEET_SUMMARY_CODES,
]);

/** Whether an IRS code is a summary code: computed from other codes, never assigned directly. */
export function isIrsSummaryCode(code: number | string): boolean {
  return IRS_SUMMARY_CODES.has(Number(code));
}

const IRS_CODE_OPTIONS: readonly IrsCodeOption[] = [...IRS_CODE_NAMES.entries()]
  .filter(([code]) => !IRS_SUMMARY_CODES.has(code))
  .sort(([a], [b]) => a - b)
  .map(([code, { name, section }]) => ({
    value: code.toString(),
    label: `${name} (${code})`,
    description: section,
  }));

/** Every assignable IRS code from the SHAAM 6111 code lists (no summary codes), sorted by code. */
export function getIrsCodeOptions(): readonly IrsCodeOption[] {
  return IRS_CODE_OPTIONS;
}

/** The SHAAM 6111 name of an IRS code, or `undefined` when the code is not in the lists. */
export function getIrsCodeName(code: number | string): string | undefined {
  return IRS_CODE_NAMES.get(Number(code))?.name;
}

/** `name (code)`, or `Unknown (code)` for a code that is not in the SHAAM 6111 lists. */
export function formatIrsCode(code: number | string): string {
  return `${getIrsCodeName(code) ?? t('Unknown')} (${code})`;
}

/**
 * Where an entity's IRS code comes from, given its own IRS code and its sort code's default:
 * - `derived`: it has none of its own and follows the sort code's default (the common case)
 * - `redundant`: its own equals the sort code's default, so it overrides nothing
 * - `override`: its own differs from the sort code's default, or the sort code has none
 * - `none`: it has neither
 */
export type IrsCodeSource = 'derived' | 'redundant' | 'override' | 'none';

export function getIrsCodeSource(
  irsCode: number | string | null | undefined,
  defaultIrsCode: number | null | undefined,
): IrsCodeSource {
  const own = irsCode === null || irsCode === undefined || irsCode === '' ? null : Number(irsCode);
  if (own === null) {
    return defaultIrsCode == null ? 'none' : 'derived';
  }
  return defaultIrsCode != null && own === defaultIrsCode ? 'redundant' : 'override';
}

/**
 * The IRS code to keep as an entity's own when the user picks one: none when it is the sort code's
 * default. The field then shows it as inherited, and the entity stays linked to its sort code.
 */
export function toOwnIrsCode(
  picked: number | null,
  defaultIrsCode: number | null | undefined,
): number | null {
  return picked === (defaultIrsCode ?? null) ? null : picked;
}

/**
 * Whether picking a new sort code should drop the entity's own IRS code, so it follows the new
 * sort code's default: when the code is the default of the previous sort code or of the new one.
 * Either way it is a copy of a default, not an override. Any other code is one the user chose, and
 * a new sort code does not overwrite it.
 */
export function shouldClearIrsCodeOnSortCodeChange({
  irsCode,
  previousDefaultIrsCode,
  nextDefaultIrsCode,
}: {
  irsCode: number | string | null | undefined;
  previousDefaultIrsCode: number | null | undefined;
  nextDefaultIrsCode: number | null | undefined;
}): boolean {
  if (irsCode === null || irsCode === undefined || irsCode === '') {
    return false;
  }
  return [previousDefaultIrsCode, nextDefaultIrsCode].includes(Number(irsCode));
}
