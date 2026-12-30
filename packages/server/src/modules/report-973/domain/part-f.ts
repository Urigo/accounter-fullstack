import { applyOverride, computedCell, finiteOrNull, roundHalfAwayFromZero } from './cells.js';
import {
  PART_F_COLUMN_LABELS,
  PART_F_COLUMN_RATES,
  partFCellId,
  partFTotalCellId,
} from './form-layout.js';
import { hasPreferredRegime, hasSpteRegime, hasTechnologyRegime } from './regime.js';
import { issue, type Form973Issue } from './rules.js';
import {
  PART_F_COLUMNS,
  PART_F_ROWS,
  type Form973AreaInput,
  type Form973Cell,
  type Form973CellOverrides,
  type Form973RegimeFamily,
  type PartFAmounts,
  type PartFColumn,
  type PartFRow,
} from './types.js';

/**
 * The cells of Part F the form allows to hold a value, per row (docs/form-973/knowledge.md §3
 * "Part F"):
 *
 * | Row | Allowed columns |
 * | --- | --------------- |
 * | 35  | 6%, 7.5%, 12%   |
 * | 36  | 5%, 7.5%, 8%, 16%, מס חברות (6% and 12% are crossed out) |
 * | 37  | מס חברות        |
 * | 38  | מס חברות        |
 *
 * This is the form's own matrix. Which of these a given company may use depends on its regimes and
 * place of activity: see `validatePartF`.
 */
export const PART_F_ALLOWED_COLUMNS: Readonly<Record<PartFRow, readonly PartFColumn[]>> = {
  35: ['c6', 'c7_5', 'c12'],
  36: ['c5', 'c7_5', 'c8', 'c16', 'corp'],
  37: ['corp'],
  38: ['corp'],
};

/** The form allows a value in this cell (the matrix above). */
export function isPartFCellAllowed(row: PartFRow, column: PartFColumn): boolean {
  return PART_F_ALLOWED_COLUMNS[row].includes(column);
}

/** Part F rows a regime family files: 36 and 38 for a preferred enterprise; all four for a technological one. */
export function partFRowsFor(families: readonly Form973RegimeFamily[]): PartFRow[] {
  return hasTechnologyRegime(families) ? [...PART_F_ROWS] : [36, 38];
}

/**
 * The columns a company may use in a row, given its regimes and place of activity: the form's
 * matrix, narrowed to the rate columns that its regimes and its development area can produce, plus
 * the corporate column. Rows the company does not file have none.
 */
export function allowedPartFColumns(
  row: PartFRow,
  families: readonly Form973RegimeFamily[],
  area: Form973AreaInput,
): PartFColumn[] {
  if (!partFRowsFor(families).includes(row)) {
    return [];
  }
  return PART_F_ALLOWED_COLUMNS[row].filter(
    column =>
      column === 'corp' ||
      (columnFitsRegime(row, column, families) && columnFitsArea(column, area.area)),
  );
}

/** The rate columns whose rate depends on the place of activity; 6% and corporate do not. */
const AREA_DEPENDENT_COLUMNS: ReadonlySet<PartFColumn> = new Set([
  'c5',
  'c7_5',
  'c8',
  'c12',
  'c16',
]);

/**
 * 5% and 7.5% are Area A rates; 8%, 12% and 16% other-area rates; 6% and corporate are neutral. A
 * distributed enterprise may use both sets. An unstated area cannot exclude anything.
 */
function columnFitsArea(column: PartFColumn, area: Form973AreaInput['area']): boolean {
  if (area === 'DISTRIBUTED' || area === null) {
    return true;
  }
  const inAreaA = area === 'AREA_A';
  switch (column) {
    case 'c5':
    case 'c7_5': {
      return inAreaA;
    }
    case 'c8':
    case 'c12':
    case 'c16': {
      return !inAreaA;
    }
    default: {
      return true;
    }
  }
}

/**
 * Which regime produces a rate column, by row:
 *
 * - row 35 (technological income): 7.5% and 12% a preferred technological enterprise (PTE), 6% a
 *   special one (SPTE);
 * - row 36 (preferred income, including income attributed to production): 5% and 8% a special
 *   preferred enterprise (SPFE), 7.5% and 16% a preferred one (PFE), or מס חברות;
 * - rows 37 and 38 and the corporate column: always.
 *
 * TO CONFIRM WITH THE ACCOUNTANT: a technological enterprise with no preferred regime has no rate
 * column in row 36 (6% and 12% are crossed out there), so its production-attributed income is
 * taken to belong in מס חברות. With no active regime nothing is excluded.
 */
function columnFitsRegime(
  row: PartFRow,
  column: PartFColumn,
  families: readonly Form973RegimeFamily[],
): boolean {
  if (families.length === 0 || column === 'corp') {
    return true;
  }
  const has = (code: Form973RegimeFamily['code']) => families.some(family => family.code === code);
  if (row === 35) {
    return column === 'c6' ? has('SPTE') : has('PTE');
  }
  if (row === 36) {
    switch (column) {
      case 'c5':
      case 'c8': {
        return has('SPFE');
      }
      case 'c7_5':
      case 'c16': {
        return has('PFE');
      }
      default: {
        return true;
      }
    }
  }
  return true;
}

/** The column of a statutory rate (percent), or `null` when the form has no column for it. */
export function partFColumnForRate(rate: number | null): PartFColumn | null {
  if (rate === null) {
    return null;
  }
  return PART_F_COLUMNS.find(column => PART_F_COLUMN_RATES[column] === rate) ?? null;
}

export interface PartFContext {
  regimes: readonly Form973RegimeFamily[];
  area: Form973AreaInput;
}

/** A cell "holds a value" when it is not empty and not 0. */
function entriesOf(amounts: PartFAmounts): { row: PartFRow; column: PartFColumn; value: number }[] {
  const entries: { row: PartFRow; column: PartFColumn; value: number }[] = [];
  for (const row of PART_F_ROWS) {
    for (const column of PART_F_COLUMNS) {
      const value = amounts[row]?.[column];
      if (value !== undefined && value !== 0) {
        entries.push({ row, column, value });
      }
    }
  }
  return entries;
}

/**
 * Validates the cells of Part F: only the allowed cells may hold a value (a 0 counts as empty).
 *
 * For each filled cell, the first of these that fails is reported and the rest are skipped:
 *
 * 1. `disallowedCell`: the form's matrix does not allow the row and column;
 * 2. `rowNotApplicable`: row 35 or 37 for a company with no technological regime;
 * 3. `specialRateWithoutSpte`: the 6% cell of row 35 without a special technological regime;
 * 4. `areaMismatch`: an Area A rate (5%, 7.5%) outside Area A, or an other-area rate (8%, 12%, 16%)
 *    in Area A. A distributed enterprise may use both;
 * 5. `rateRegimeMismatch` (warning): a rate that no active regime produces in that row.
 *
 * With the area unstated (field 2 unanswered), an area-dependent column cannot be checked: it gets
 * an `areaUnknown` warning, and the regime check still runs. With no active regime, rules 2 and 5
 * are skipped (nothing is known to contradict).
 */
export function validatePartF(amounts: PartFAmounts, context: PartFContext): Form973Issue[] {
  const issues: Form973Issue[] = [];
  const { regimes, area } = context;
  const known = regimes.length > 0;
  for (const { row, column } of entriesOf(amounts)) {
    const id = partFCellId(row, column);
    const where = `row ${row}, ${PART_F_COLUMN_LABELS[column]}`;
    if (!isPartFCellAllowed(row, column)) {
      issues.push(
        issue('973.partF.disallowedCell', `The form does not allow a value in ${where}.`, id),
      );
      continue;
    }
    if ((row === 35 || row === 37) && known && !hasTechnologyRegime(regimes)) {
      issues.push(
        issue(
          '973.partF.rowNotApplicable',
          `Row ${row} is for technological enterprises; none is active, yet ${where} holds a value.`,
          id,
        ),
      );
      continue;
    }
    if (row === 35 && column === 'c6' && !hasSpteRegime(regimes)) {
      issues.push(
        issue(
          '973.partF.specialRateWithoutSpte',
          'The 6% cell of row 35 needs a special preferred technological enterprise.',
          id,
        ),
      );
      continue;
    }
    if (!columnFitsArea(column, area.area)) {
      issues.push(
        issue(
          '973.partF.areaMismatch',
          `${where} does not fit the place of activity (${area.area}).`,
          id,
        ),
      );
      continue;
    }
    if (area.area === null && AREA_DEPENDENT_COLUMNS.has(column)) {
      issues.push(
        issue(
          '973.partF.areaUnknown',
          `${where} depends on the place of activity, which field 2 does not state.`,
          id,
        ),
      );
    }
    if (known && !columnFitsRegime(row, column, regimes)) {
      issues.push(
        issue(
          '973.partF.rateRegimeMismatch',
          `${where}: none of the active regimes (${regimes.map(family => family.code).join(', ')}) is taxed at ${PART_F_COLUMN_LABELS[column]} in that row.`,
          id,
        ),
      );
    }
  }
  return issues;
}

/**
 * Splits an amount between the Area A part and the other-area part of a distributed enterprise.
 *
 * The amount is first rounded to whole shekels (half away from zero); the part with the smaller
 * share is `round(amount × share)`, capped at half the amount, and the other part is the
 * remainder, so the two parts always add up to the rounded amount and the **remainder goes to the
 * larger part**. With equal shares the extra shekel goes to Area A. A negative amount (a loss) is
 * split on its absolute value and keeps its sign. A share of 0 or 100 puts everything in one part.
 *
 * @param areaAPercent the Area A share as a percent, 0 to 100.
 * @throws RangeError when the share is not a finite number from 0 to 100.
 */
export function splitByAreaShare(
  amount: number,
  areaAPercent: number,
): { areaA: number; other: number } {
  if (!Number.isFinite(areaAPercent) || areaAPercent < 0 || areaAPercent > 100) {
    throw new RangeError(`The Area A share must be a percent from 0 to 100, got ${areaAPercent}.`);
  }
  const areaAShare = areaAPercent / 100;
  const sign = Math.sign(amount);
  const whole = Math.round(Math.abs(amount));
  const smallerShare = Math.min(areaAShare, 1 - areaAShare);
  // The epsilon keeps a share like 15% of 10 (1.4999999999999998 in floating point) at 1.5.
  const smaller = Math.min(Math.round(whole * smallerShare + 1e-9), Math.floor(whole / 2));
  const larger = whole - smaller;
  const areaAIsLarger = areaAShare >= 0.5;
  const areaA = (areaAIsLarger ? larger : smaller) * sign;
  const other = (areaAIsLarger ? smaller : larger) * sign;
  return { areaA: areaA === 0 ? 0 : areaA, other: other === 0 ? 0 : other };
}

export interface PartFInput {
  regimes: readonly Form973RegimeFamily[];
  area: Form973AreaInput;
  /**
   * The books' taxable income outside sort code 991 (`taxAmounts.taxableIncomeAmount`). For a
   * preferred enterprise it is the preferred income of row 36. `null` = the books were not read
   * (the computation failed): no row 36 default is placed (withheld reason `NO_BOOKS`), nothing is said
   * about a loss or about the default's assumption, and `buildForm973` does not reconcile.
   * Overrides work as always.
   */
  taxableIncomeAmount: number | null;
  /**
   * The sort code 991 income (`taxAmounts.specialTaxableIncome.amount`): taxed at the regular rate,
   * so it is row 38 in the corporate column. `null` = not known: row 38 is not placed.
   */
  specialTaxableIncomeAmount: number | null;
  /**
   * The statutory rates (percent) of the regime in each area, from `statutoryTaxRateOf` (called once
   * per area). A company in Area A uses `areaA`, outside it (or with the area unstated) `other`,
   * and a distributed one both.
   *
   * The caller passes the rates of the **active PFE/SPFE regime** (SPFE wins when both are active),
   * i.e. `statutoryTaxRateOf(regime, 'AREA_A', year)` and `statutoryTaxRateOf(regime, 'OTHER',
   * year)`. For a technological enterprise they matter only when a preferred regime is active too:
   * they pick the column of the production attribution P in row 36. Without a preferred regime P
   * goes to מס חברות and these rates are unused.
   */
  statutoryRates: { areaA: number | null; other: number | null };
  /**
   * The statutory rates (percent) of the **active technological regime** (SPTE wins over PTE), per
   * area: `statutoryTaxRateOf(regime, 'AREA_A' | 'OTHER', year)`. They pick the column of row 35
   * (6% for a special enterprise, 7.5% Area A and 12% elsewhere for a plain one). Unused without a
   * technological regime; absent = unknown (row 35 then has no rate column).
   */
  technologyRates?: { areaA: number | null; other: number | null };
  /**
   * Part D's final nexus ratio, a fraction from 0 to 1 (after the override of `D.r27.total`):
   * `buildForm973` passes it. `null` / absent / outside 0 to 1 = there is none (no Part D, or it
   * could not be computed): no row 35 default (`973.partF.noNexusRatio`).
   */
  nexusRatio?: number | null;
  /**
   * The production attribution P of this year's profile (shekels, row 36): direct production costs
   * plus 10%, or a transfer-pricing figure (regulation 6(a)). Never derived from the cost of sales.
   * `null` / absent = none. A technological enterprise only; for any other regime it is ignored
   * with `973.partF.attributionIgnored`.
   */
  productionAttribution?: number | null;
  /**
   * The marketing attribution M of this year's profile (shekels, row 37, corporate column), from a
   * transfer-pricing study (regulation 6(c)). `null` / absent = none. Same scope as
   * `productionAttribution`.
   */
  marketingAttribution?: number | null;
  /**
   * Overrides by cell ID (`F.r36.c7_5`); only numbers are used. The column totals are always
   * computed, so an override of `F.total.<column>` is ignored here (`checkOverrides` reports it).
   * Pass them through `checkOverrides` first to learn about the others.
   */
  overrides?: Form973CellOverrides;
}

export interface PartFResult {
  cells: Form973Cell[];
  issues: Form973Issue[];
  /** The whole-shekel amounts after overrides. */
  amounts: PartFAmounts;
  /** Column totals, the sum of the cells after overrides; columns with no cell are absent. */
  totals: Partial<Record<PartFColumn, number>>;
  /** The sum of the totals: compare it with the books' taxable income. */
  grandTotal: number;
  /**
   * `true` when the default was placed in full (or there was nothing to place): row 36 for a
   * preferred enterprise; rows 35 to 38 for a technological one. `false` when it was deliberately
   * withheld or is incomplete, see `defaultWithheldReasons`. The 991 income in row 38 is placed
   * either way (when it is known). A withheld default makes the total differ from the books by
   * design, so `buildForm973` does not reconcile it unless overrides fill the gap (never for
   * `NO_BOOKS`: without books there is nothing to reconcile with).
   */
  defaultPlaced: boolean;
  /**
   * Every reason the default is withheld or incomplete, in the order they arose (a missing Area A
   * share and a missing nexus ratio can both apply); empty when `defaultPlaced`.
   */
  defaultWithheldReasons: readonly PartFDefaultWithheldReason[];
  /** The first of `defaultWithheldReasons`; `null` when `defaultPlaced`. */
  defaultWithheldReason: PartFDefaultWithheldReason | null;
}

/** Why `buildPartF` did not place the default (row 36 for a preferred enterprise, rows 35 to 37 for a technological one) in full. */
export type PartFDefaultWithheldReason =
  | 'NO_BOOKS'
  | 'LOSS_YEAR'
  | 'NO_NEXUS_RATIO'
  | 'ATTRIBUTION_EXCEEDS_INCOME'
  | 'SHARE_MISSING'
  | 'SHARE_INVALID'
  | 'NO_RATE_COLUMN';

/** A readable phrase for each withheld reason, as `973.partF.reconciliationSkipped` quotes it. */
export const PART_F_WITHHELD_REASON_TEXT: Readonly<Record<PartFDefaultWithheldReason, string>> = {
  NO_BOOKS: 'the books were not read, so no row 36 default was placed',
  LOSS_YEAR: 'the taxable income is a loss, so no row 36 default was placed',
  NO_NEXUS_RATIO:
    'there is no nexus ratio, so row 35 and the non-nexus part of row 38 were not placed',
  ATTRIBUTION_EXCEEDS_INCOME:
    'the production and marketing attributions exceed the taxable income, so rows 35 to 37 were not placed',
  SHARE_MISSING: 'the Area A share is missing, so the default was not split',
  SHARE_INVALID: 'the Area A share is invalid, so the default was not split',
  NO_RATE_COLUMN: 'a statutory rate has no column in its row, so the default is incomplete',
};

function setAmount(amounts: PartFAmounts, row: PartFRow, column: PartFColumn, value: number): void {
  const rowAmounts = (amounts[row] ??= {});
  rowAmounts[column] = (rowAmounts[column] ?? 0) + value;
}

/**
 * The default Part F, then the overrides. A preferred enterprise gets the stage 1 default; a
 * technological one (PTE or SPTE) gets the stage 2 default of rows 35 to 38.
 *
 * Defaults follow how the books already split the income:
 *
 * - **Preferred enterprise, row 36** = `taxableIncomeAmount`, in the column of the regime's
 *   statutory rate (Area A or other area, from `statutoryRates`). A distributed enterprise splits
 *   it between its Area A and other-area columns by the Area A share (`splitByAreaShare`; a 0 or
 *   100 share puts it all in one column, and Part A warns about it). This assumes all of it is
 *   preferred income, which an INFO issue says (`defaultAssumesAllPreferred`): finance income, rent
 *   and capital gains belong in row 38 and need an override.
 * - **Technological enterprise** (`placeTechnologyIncome`): `base = taxable income outside 991 − P −
 *   M`. Row 36 = P (the production attribution input, in the preferred rate column when a preferred
 *   regime is active too, else מס חברות), row 37 = M (מס חברות), row 35 = `base × nexus ratio` in
 *   the column of the technological rate (6% SPTE; 7.5% Area A and 12% elsewhere for a PTE; a
 *   distributed enterprise splits it by the Area A share), and the non-nexus part
 *   `base × (1 − ratio)` goes to row 38 (מס חברות). Without a nexus ratio there is no row 35
 *   default and a warning says so. P and M are inputs, never derived from the books.
 * - **Row 38** = the sort code 991 income, in מס חברות (plus the non-nexus part above). It is placed
 *   whatever the regime, loss year or share state, as long as the 991 income is known (not
 *   `null`). Whether the row 36 / 35 default was placed is `defaultPlaced`.
 * - **No books** (`taxableIncomeAmount` is `null`): no default, no `lossYear` and no assumption
 *   issue; the withheld reason is `NO_BOOKS`. Overrides and the validation are unchanged.
 * - A **loss** (negative `taxableIncomeAmount`) gets no default in rows 35 to 37 or 36, only a
 *   warning: the loss is carried forward and the accountant decides the figures.
 * - An invalid Area A share is reported by Part A (`distributedShareInvalid`); the split amount is
 *   then left empty here. A missing share is reported here (`distributedShareMissing`).
 *
 * Amounts are whole shekels (half away from zero). Column totals are the sum of the cells after
 * overrides, and the result is validated with `validatePartF`. Overrides of Part F cells do not
 * feed the other Part F defaults (an overridden row 36 does not change row 35); the Part D ratio
 * override does, because Part D is computed first.
 */
export function buildPartF(input: PartFInput): PartFResult {
  const issues: Form973Issue[] = [];
  const computed: PartFAmounts = {};
  const { regimes, area } = input;

  const noBooks = input.taxableIncomeAmount === null;
  const technology = hasTechnologyRegime(regimes);
  let reasons: PartFDefaultWithheldReason[];
  if (noBooks) {
    reasons = ['NO_BOOKS'];
  } else if (technology) {
    reasons = placeTechnologyIncome(computed, input, issues);
  } else {
    const reason = placePreferredIncome(computed, input, issues);
    reasons = reason === null ? [] : [reason];
  }
  if (technology && hasPreferredRegime(regimes)) {
    issues.push(
      issue(
        '973.partF.mixedPreferredAndTechnology',
        'A preferred and a technological regime are both active: the technological default applies, so row 36 holds only the production attribution. Move the preferred non-technological income from rows 35 and 38 into row 36 with overrides.',
        partFCellId(36, 'corp'),
      ),
    );
  }
  if (!technology) {
    const ignored = [
      ['production', input.productionAttribution],
      ['marketing', input.marketingAttribution],
    ].filter(([, amount]) => typeof amount === 'number' && amount > 0);
    if (ignored.length > 0) {
      issues.push(
        issue(
          '973.partF.attributionIgnored',
          `The profile has a ${ignored.map(([kind]) => kind).join(' and ')} attribution, but the enterprise is without a technological regime: rows 36 and 37 take no attribution, so it was ignored.`,
          partFCellId(36, 'corp'),
        ),
      );
    }
  }
  // Row 38 (the sort code 991 income, taxed at the regular rate) is placed whatever the regime,
  // loss year or share state, when the 991 income is known: it does not depend on the row 36
  // split.
  const special = roundHalfAwayFromZero(finiteOrNull(input.specialTaxableIncomeAmount) ?? 0);
  if (special !== 0) {
    setAmount(computed, 38, 'corp', special);
  }

  // Cells, with overrides applied cell by cell.
  const overrides = input.overrides ?? {};
  const cells: Form973Cell[] = [];
  const amounts: PartFAmounts = {};
  const computedTotals: Partial<Record<PartFColumn, number>> = {};
  const totals: Partial<Record<PartFColumn, number>> = {};

  for (const row of PART_F_ROWS) {
    for (const column of PART_F_COLUMNS) {
      const id = partFCellId(row, column);
      const computedValue = computed[row]?.[column];
      const override = numericOverride(overrides, id);
      if (computedValue === undefined && override === undefined) {
        continue;
      }
      const base: Form973Cell =
        computedValue === undefined
          ? { id, value: null, source: 'COMPUTED', computedValue: null }
          : computedCell(id, computedValue);
      const cell = override === undefined ? base : applyOverride(base, { [id]: override });
      cells.push(cell);
      const value = override ?? computedValue ?? 0;
      (amounts[row] ??= {})[column] = value;
      computedTotals[column] = (computedTotals[column] ?? 0) + (computedValue ?? 0);
      totals[column] = (totals[column] ?? 0) + value;
    }
  }

  let grandTotal = 0;
  for (const column of PART_F_COLUMNS) {
    const total = totals[column];
    if (total === undefined) {
      continue;
    }
    const id = partFTotalCellId(column);
    // a total is computed: it differs from `computedValue` when a cell above it is overridden
    cells.push({ ...computedCell(id, computedTotals[column] ?? 0), value: total });
    grandTotal += total;
  }

  issues.push(...validatePartF(amounts, { regimes, area }));
  const distinctReasons = [...new Set(reasons)];
  return {
    cells,
    issues,
    amounts,
    totals,
    grandTotal,
    defaultPlaced: distinctReasons.length === 0,
    defaultWithheldReasons: distinctReasons,
    defaultWithheldReason: distinctReasons[0] ?? null,
  };
}

function numericOverride(overrides: Form973CellOverrides, id: string): number | undefined {
  if (!Object.hasOwn(overrides, id)) {
    return undefined;
  }
  const value = overrides[id];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

interface AreaRates {
  areaA: number | null;
  other: number | null;
}

/**
 * Places `amount` (whole shekels, not 0) in `row` by the development area: Area A, other area, or
 * both for a distributed enterprise (split by the Area A share, `splitByAreaShare`). The column
 * comes from the statutory rate of the area. Reports why nothing (or not everything) was placed:
 * a missing share (`distributedShareMissing`), an invalid one (Part A reports it) or a rate with
 * no column in that row (`noRateColumn`). A distributed enterprise whose two rates land in one
 * column (a special technological enterprise: 6% in both) needs no share.
 *
 * @returns `placed` when anything was put in a cell, and the reason it is incomplete, if any.
 */
function placeByArea(
  computed: PartFAmounts,
  issues: Form973Issue[],
  row: PartFRow,
  amount: number,
  area: Form973AreaInput,
  rates: AreaRates,
): { placed: boolean; withheld: PartFDefaultWithheldReason | null } {
  const path = partFCellId(row, 'corp');
  const columnFor = (rate: number | null, areaName: string): PartFColumn | null => {
    const column = partFColumnForRate(rate);
    if (column === null || !isPartFCellAllowed(row, column)) {
      issues.push(
        issue(
          '973.partF.noRateColumn',
          `The statutory rate ${rate === null ? '(unknown)' : `${rate}%`} for ${areaName} has no row ${row} column, so the amount was not placed.`,
          path,
        ),
      );
      return null;
    }
    return column;
  };

  let placed = false;
  let withheld: PartFDefaultWithheldReason | null = null;
  const sameColumn =
    partFColumnForRate(rates.areaA) !== null &&
    partFColumnForRate(rates.areaA) === partFColumnForRate(rates.other);
  if (area.area === 'DISTRIBUTED' && !sameColumn) {
    const share = area.areaAShare;
    if (share === null || share === undefined) {
      // raised once, even when several rows (35 and 36) need the share
      if (!issues.some(found => found.ruleId === '973.partF.distributedShareMissing')) {
        issues.push(
          issue(
            '973.partF.distributedShareMissing',
            'The distributed enterprise has no Area A share, so the amount of row 35 or 36 was not split.',
            path,
          ),
        );
      }
      return { placed, withheld: 'SHARE_MISSING' };
    }
    if (!Number.isFinite(share) || share < 0 || share > 100) {
      return { placed, withheld: 'SHARE_INVALID' }; // Part A reports the invalid share.
    }
    const split = splitByAreaShare(amount, share);
    if (split.areaA !== 0) {
      const column = columnFor(rates.areaA, 'Area A');
      if (column === null) {
        withheld = 'NO_RATE_COLUMN';
      } else {
        setAmount(computed, row, column, split.areaA);
        placed = true;
      }
    }
    if (split.other !== 0) {
      const column = columnFor(rates.other, 'the other area');
      if (column === null) {
        withheld = 'NO_RATE_COLUMN';
      } else {
        setAmount(computed, row, column, split.other);
        placed = true;
      }
    }
  } else {
    // a distributed enterprise with one column for both areas is placed as Area A
    const inAreaA = area.area === 'AREA_A' || area.area === 'DISTRIBUTED';
    const column = columnFor(
      inAreaA ? rates.areaA : rates.other,
      inAreaA ? 'Area A' : 'the area outside Area A',
    );
    if (column === null) {
      withheld = 'NO_RATE_COLUMN';
    } else {
      setAmount(computed, row, column, amount);
      placed = true;
    }
  }
  return { placed, withheld };
}

/**
 * Places the row 36 default (preferred enterprise) into `computed`. Returns why it was withheld, or
 * `null` when it was placed (a zero income has nothing to place and counts as placed).
 */
function placePreferredIncome(
  computed: PartFAmounts,
  input: PartFInput,
  issues: Form973Issue[],
): PartFDefaultWithheldReason | null {
  const income = roundHalfAwayFromZero(finiteOrNull(input.taxableIncomeAmount) ?? 0);
  if (income === 0) {
    return null;
  }
  const row36Path = partFCellId(36, 'corp');
  if (income < 0) {
    issues.push(
      issue(
        '973.partF.lossYear',
        `The taxable income ${income} is a loss: no default was placed in row 36. The loss is carried forward (form 1214 code 164) and the accountant decides the Part F figures.`,
        row36Path,
      ),
    );
    return 'LOSS_YEAR';
  }
  const { placed, withheld } = placeByArea(
    computed,
    issues,
    36,
    income,
    input.area,
    input.statutoryRates,
  );
  if (placed) {
    issues.push(
      issue(
        '973.partF.defaultAssumesAllPreferred',
        'The default places all taxable income outside sort code 991 in row 36 as preferred income. Finance income, rent and capital gains belong in row 38 (footnote 38): override them if they are in the books.',
        row36Path,
      ),
    );
  }
  return withheld;
}

/** A valid nexus ratio is a finite fraction from 0 to 1. */
function validNexusRatio(ratio: number | null | undefined): number | null {
  return typeof ratio === 'number' && Number.isFinite(ratio) && ratio >= 0 && ratio <= 1
    ? ratio
    : null;
}

/**
 * Places the technological default (stage 2) into `computed`; the books are known.
 *
 * `base = income − P − M` (the income outside 991, rounded, less the two attributions, each rounded
 * to whole shekels). Row 36 gets P and row 37 gets M, row 35 gets `round(base × ratio)` and the rest
 * of the base, `base − row 35`, goes to row 38, so the cells add up to the income exactly.
 *
 * - A loss: nothing is placed (`lossYear`). A zero income places nothing.
 * - Attributions above the income (`base` below 0): nothing is placed (`attributionExceedsIncome`).
 * - No usable nexus ratio: P and M are placed, rows 35 and the non-nexus part of 38 are not
 *   (`noNexusRatio`); the base cannot be split.
 *
 * - P and M equal to the whole income (`base` 0): both are placed and nothing is left to split, so
 *   no ratio is needed and the default is complete.
 *
 * Returns every reason the default is incomplete (empty when it was placed in full).
 */
function placeTechnologyIncome(
  computed: PartFAmounts,
  input: PartFInput,
  issues: Form973Issue[],
): PartFDefaultWithheldReason[] {
  const income = roundHalfAwayFromZero(finiteOrNull(input.taxableIncomeAmount) ?? 0);
  const production = roundHalfAwayFromZero(
    Math.max(0, finiteOrNull(input.productionAttribution) ?? 0),
  );
  const marketing = roundHalfAwayFromZero(
    Math.max(0, finiteOrNull(input.marketingAttribution) ?? 0),
  );
  const row35Path = partFCellId(35, 'c12');
  if (income < 0) {
    issues.push(
      issue(
        '973.partF.lossYear',
        `The taxable income ${income} is a loss: no default was placed in rows 35 to 37. The loss is carried forward (form 1214 code 164) and the accountant decides the Part F figures.`,
        row35Path,
      ),
    );
    return ['LOSS_YEAR'];
  }
  if (income === 0 && production === 0 && marketing === 0) {
    return [];
  }
  const base = income - production - marketing;
  if (base < 0) {
    issues.push(
      issue(
        '973.partF.attributionExceedsIncome',
        `The production attribution ${production} and the marketing attribution ${marketing} add up to more than the taxable income ${income}: no default was placed in rows 35 to 37. Check the attributions in the profile.`,
        partFCellId(36, 'corp'),
      ),
    );
    return ['ATTRIBUTION_EXCEEDS_INCOME'];
  }

  const reasons: PartFDefaultWithheldReason[] = [];
  if (production !== 0) {
    if (hasPreferredRegime(input.regimes)) {
      const result = placeByArea(
        computed,
        issues,
        36,
        production,
        input.area,
        input.statutoryRates,
      );
      if (result.withheld !== null) {
        reasons.push(result.withheld);
      }
    } else {
      setAmount(computed, 36, 'corp', production);
    }
  }
  if (marketing !== 0) {
    setAmount(computed, 37, 'corp', marketing);
  }

  // P and M equal to the whole income: nothing is left to split, so no ratio is needed
  if (base === 0) {
    return reasons;
  }

  const ratio = validNexusRatio(input.nexusRatio);
  if (ratio === null) {
    issues.push(
      issue(
        '973.partF.noNexusRatio',
        `There is no nexus ratio (Part D has not computed one), so row 35 and the non-nexus part of row 38 were not placed: the income to split is ${base}. Fill Part D (or override its row 27), or override rows 35 and 38.`,
        row35Path,
      ),
    );
    return [...reasons, 'NO_NEXUS_RATIO'];
  }

  const row35 = roundHalfAwayFromZero(base * ratio);
  const nonNexus = base - row35;
  if (row35 !== 0) {
    const result = placeByArea(
      computed,
      issues,
      35,
      row35,
      input.area,
      input.technologyRates ?? { areaA: null, other: null },
    );
    if (result.withheld !== null) {
      reasons.push(result.withheld);
    }
  }
  if (nonNexus !== 0) {
    setAmount(computed, 38, 'corp', nonNexus);
  }
  issues.push(
    issue(
      '973.partF.technologyDefaultPlaced',
      `Row 35 is (taxable income outside sort code 991 ${income} − production attribution ${production} − marketing attribution ${marketing}) × the nexus ratio ${Math.round(ratio * 10_000) / 100}% = ${row35}; the non-nexus part ${nonNexus} is in row 38 at the regular rate. All the income outside sort code 991 is assumed technological: finance income, rent and capital gains belong in row 38 (footnote 38). The attributions are profile inputs, never taken from the cost of sales.`,
      row35Path,
    ),
  );
  return reasons;
}

export interface PartFReconciliationInput {
  /** The sum of the Part F column totals. */
  partFTotal: number;
  /** `taxAmounts.taxableIncomeAmount` (it already excludes sort code 991). */
  taxableIncomeAmount: number;
  /** `taxAmounts.specialTaxableIncome.amount`. */
  specialTaxableIncomeAmount: number;
  /** The accepted difference in shekels; defaults to `PART_F_RECONCILIATION_TOLERANCE`. */
  tolerance?: number;
  /**
   * Set when the row 36 default was withheld on purpose (`PartFResult.defaultWithheldReason`) and no
   * override fills row 36: the total is expected to differ, so no `totalMismatch` is raised. A single
   * INFO `973.partF.reconciliationSkipped` names the reason instead.
   */
  skipReason?: PartFDefaultWithheldReason;
  /** Several reasons at once (see `PartFResult.defaultWithheldReasons`); used with, or instead of, `skipReason`. */
  skipReasons?: readonly PartFDefaultWithheldReason[];
}

export interface PartFReconciliation {
  /** `taxableIncomeAmount + specialTaxableIncomeAmount`. */
  expected: number;
  /** `partFTotal − expected`. */
  difference: number;
  withinTolerance: boolean;
  /** `true` when the comparison was not enforced (`skipReason`); `difference` is still reported. */
  skipped: boolean;
  issues: Form973Issue[];
}

/**
 * Whole-shekel rounding of the rows (up to half a shekel each) is the only difference between the
 * form and the books when nothing is overridden, so a shekel is accepted by default.
 */
export const PART_F_RECONCILIATION_TOLERANCE = 1;

/**
 * Part F total against the books: the form's total taxable income must equal
 * `taxableIncomeAmount + specialTaxableIncome.amount`. A difference above the tolerance is a
 * `973.partF.totalMismatch` warning. Its `path` is the pseudo-path `F.total` (all total cells
 * together), not a layout cell ID.
 *
 * With `skipReason` (the row 36 default was withheld on purpose) the check is not enforced: the
 * result carries one INFO `973.partF.reconciliationSkipped` naming the reason, and never a
 * `totalMismatch`. `difference` and `withinTolerance` are still computed for display.
 */
export function reconcilePartFTotal(input: PartFReconciliationInput): PartFReconciliation {
  const tolerance = input.tolerance ?? PART_F_RECONCILIATION_TOLERANCE;
  const expected = input.taxableIncomeAmount + input.specialTaxableIncomeAmount;
  const difference = input.partFTotal - expected;
  const withinTolerance = Math.abs(difference) <= tolerance;
  const skipReasons = [
    ...(input.skipReason === undefined ? [] : [input.skipReason]),
    ...(input.skipReasons ?? []),
  ];
  if (skipReasons.length > 0) {
    return {
      expected,
      difference,
      withinTolerance,
      skipped: true,
      issues: [
        issue(
          '973.partF.reconciliationSkipped',
          `The Part F total was not reconciled with the books: ${[...new Set(skipReasons)].map(reason => PART_F_WITHHELD_REASON_TEXT[reason]).join('; ')}.`,
          'F.total',
        ),
      ],
    };
  }
  return {
    expected,
    difference,
    withinTolerance,
    skipped: false,
    issues: withinTolerance
      ? []
      : [
          issue(
            '973.partF.totalMismatch',
            `The Part F total ${input.partFTotal} differs from the books taxable income ${expected} by ${difference}.`,
            'F.total',
          ),
        ],
  };
}
