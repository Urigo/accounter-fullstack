import { applyOverride, computedCell, finiteOrNull, roundHalfAwayFromZero } from './cells.js';
import {
  PART_F_COLUMN_LABELS,
  PART_F_COLUMN_RATES,
  partFCellId,
  partFTotalCellId,
} from './form-layout.js';
import { hasSpteRegime, hasTechnologyRegime } from './regime.js';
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

/** Part F rows a regime family files: stage 1 fills 36 and 38; 35 and 37 are technological. */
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
   * (skipped or failed): no row 36 default is placed (withheld reason `NO_BOOKS`), nothing is said
   * about a loss or about the default's assumption, and `buildForm973` does not reconcile. A
   * technological regime still raises `technologyRowsPending`. Overrides work as always.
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
   * year)`. A technological regime has no row 36 default here, so its rates are not needed.
   */
  statutoryRates: { areaA: number | null; other: number | null };
  /**
   * Overrides by cell ID (`F.r36.c7_5`, `F.total.c7_5`); only numbers are used. Pass them through
   * `checkOverrides` first to learn about the others.
   */
  overrides?: Form973CellOverrides;
}

export interface PartFResult {
  cells: Form973Cell[];
  issues: Form973Issue[];
  /** The whole-shekel amounts after overrides. */
  amounts: PartFAmounts;
  /** Column totals, after overrides; columns with no cell are absent. */
  totals: Partial<Record<PartFColumn, number>>;
  /** The sum of the totals: compare it with the books' taxable income. */
  grandTotal: number;
  /**
   * `true` when the row 36 default was placed (or there was nothing to place). `false` when it was
   * deliberately withheld, see `defaultWithheldReason`. Row 38 is placed either way (when the 991
   * income is known). A withheld default makes the total differ from the books by design, so
   * `buildForm973` does not reconcile it unless an override fills row 36 (never for `NO_BOOKS`:
   * without books there is nothing to reconcile with).
   */
  defaultPlaced: boolean;
  /** Why the row 36 default was withheld; `null` when `defaultPlaced`. */
  defaultWithheldReason: PartFDefaultWithheldReason | null;
}

/** Why `buildPartF` did not place the row 36 default. */
export type PartFDefaultWithheldReason =
  | 'NO_BOOKS'
  | 'LOSS_YEAR'
  | 'TECHNOLOGY_REGIME'
  | 'SHARE_MISSING'
  | 'SHARE_INVALID'
  | 'NO_RATE_COLUMN';

/** A readable phrase for each withheld reason, as `973.partF.reconciliationSkipped` quotes it. */
export const PART_F_WITHHELD_REASON_TEXT: Readonly<Record<PartFDefaultWithheldReason, string>> = {
  NO_BOOKS: 'the books were not read, so no row 36 default was placed',
  LOSS_YEAR: 'the taxable income is a loss, so no row 36 default was placed',
  TECHNOLOGY_REGIME: 'a technological regime is active, so no row 36 default was placed',
  SHARE_MISSING: 'the Area A share is missing, so row 36 was not split',
  SHARE_INVALID: 'the Area A share is invalid, so row 36 was not split',
  NO_RATE_COLUMN: 'a statutory rate has no row 36 column, so row 36 is incomplete',
};

function setAmount(amounts: PartFAmounts, row: PartFRow, column: PartFColumn, value: number): void {
  const rowAmounts = (amounts[row] ??= {});
  rowAmounts[column] = (rowAmounts[column] ?? 0) + value;
}

/**
 * The default Part F of a preferred enterprise (stage 1), then the overrides.
 *
 * Defaults follow how the books already split the income:
 *
 * - **Row 36** = `taxableIncomeAmount`, in the column of the regime's statutory rate (Area A or
 *   other area, from `statutoryRates`). A distributed enterprise splits it between its Area A and
 *   other-area columns by the Area A share (`splitByAreaShare`; a 0 or 100 share puts it all in one
 *   column, and Part A warns about it). This assumes all of it is preferred income, which an INFO
 *   issue says (`defaultAssumesAllPreferred`): finance income, rent and capital gains belong in
 *   row 38 and need an override.
 * - **Row 38** = the sort code 991 income, in מס חברות. It is placed whatever the regime, loss
 *   year or share state, as long as the 991 income is known (not `null`). Whether the row 36
 *   default was placed is `defaultPlaced`.
 * - **No books** (`taxableIncomeAmount` is `null`): no row 36 default, no `lossYear` and no
 *   `defaultAssumesAllPreferred`; the withheld reason is `NO_BOOKS`. A technological regime still
 *   raises `technologyRowsPending`. Overrides and the validation are unchanged.
 * - A **loss** (negative `taxableIncomeAmount`) gets no default in row 36, only a warning: the loss
 *   is carried forward and the accountant decides the figures.
 * - An invalid Area A share is reported by Part A (`distributedShareInvalid`); row 36 is then left
 *   empty here. A missing share is reported here (`distributedShareMissing`).
 *
 * Amounts are whole shekels (half away from zero). A technological regime makes row 36 the
 * production-attributed income and adds rows 35 and 37, which stage 2 computes: no default is
 * placed and an INFO issue says so, though overrides still work. Column totals are the sum of the
 * cells after overrides, and the result is validated with `validatePartF`.
 */
export function buildPartF(input: PartFInput): PartFResult {
  const issues: Form973Issue[] = [];
  const computed: PartFAmounts = {};
  const { regimes, area } = input;

  const noBooks = input.taxableIncomeAmount === null;
  let defaultWithheldReason: PartFDefaultWithheldReason | null;
  if (hasTechnologyRegime(regimes)) {
    defaultWithheldReason = noBooks ? 'NO_BOOKS' : 'TECHNOLOGY_REGIME';
    issues.push(
      issue(
        '973.partF.technologyRowsPending',
        'Rows 35 and 37 and the production attribution of row 36 are not computed yet; no default split was made.',
        partFCellId(35, 'c12'),
      ),
    );
  } else if (noBooks) {
    defaultWithheldReason = 'NO_BOOKS';
  } else {
    defaultWithheldReason = placePreferredIncome(computed, input, issues);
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
    const base = computedCell(id, computedTotals[column] ?? 0);
    const override = numericOverride(overrides, id);
    const cell =
      override === undefined ? { ...base, value: total } : applyOverride(base, { [id]: override });
    cells.push(cell);
    const effective = override ?? total;
    totals[column] = effective;
    grandTotal += effective;
  }

  issues.push(...validatePartF(amounts, { regimes, area }));
  return {
    cells,
    issues,
    amounts,
    totals,
    grandTotal,
    defaultPlaced: defaultWithheldReason === null,
    defaultWithheldReason,
  };
}

function numericOverride(overrides: Form973CellOverrides, id: string): number | undefined {
  if (!Object.hasOwn(overrides, id)) {
    return undefined;
  }
  const value = overrides[id];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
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
  const { area, statutoryRates } = input;
  const columnFor = (rate: number | null, areaName: string): PartFColumn | null => {
    const column = partFColumnForRate(rate);
    if (column === null || !isPartFCellAllowed(36, column)) {
      issues.push(
        issue(
          '973.partF.noRateColumn',
          `The statutory rate ${rate === null ? '(unknown)' : `${rate}%`} for ${areaName} has no row 36 column, so the amount was not placed.`,
          row36Path,
        ),
      );
      return null;
    }
    return column;
  };

  let placed = false;
  let withheld: PartFDefaultWithheldReason | null = null;
  if (area.area === 'DISTRIBUTED') {
    const share = area.areaAShare;
    if (share === null || share === undefined) {
      issues.push(
        issue(
          '973.partF.distributedShareMissing',
          'The distributed enterprise has no Area A share, so row 36 was not split.',
          row36Path,
        ),
      );
      return 'SHARE_MISSING';
    }
    if (!Number.isFinite(share) || share < 0 || share > 100) {
      return 'SHARE_INVALID'; // Part A reports the invalid share.
    }
    const split = splitByAreaShare(income, share);
    if (split.areaA !== 0) {
      const column = columnFor(statutoryRates.areaA, 'Area A');
      if (column === null) {
        withheld = 'NO_RATE_COLUMN';
      } else {
        setAmount(computed, 36, column, split.areaA);
        placed = true;
      }
    }
    if (split.other !== 0) {
      const column = columnFor(statutoryRates.other, 'the other area');
      if (column === null) {
        withheld = 'NO_RATE_COLUMN';
      } else {
        setAmount(computed, 36, column, split.other);
        placed = true;
      }
    }
  } else {
    const inAreaA = area.area === 'AREA_A';
    const column = columnFor(
      inAreaA ? statutoryRates.areaA : statutoryRates.other,
      inAreaA ? 'Area A' : 'the area outside Area A',
    );
    if (column === null) {
      withheld = 'NO_RATE_COLUMN';
    } else {
      setAmount(computed, 36, column, income);
      placed = true;
    }
  }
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
  if (input.skipReason !== undefined) {
    return {
      expected,
      difference,
      withinTolerance,
      skipped: true,
      issues: [
        issue(
          '973.partF.reconciliationSkipped',
          `The Part F total was not reconciled with the books: ${PART_F_WITHHELD_REASON_TEXT[input.skipReason]}.`,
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
