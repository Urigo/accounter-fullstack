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
 * | 36  | 5%, 7.5%, 8%, 12%, 16%, מס חברות |
 * | 37  | מס חברות        |
 * | 38  | מס חברות        |
 *
 * This is the form's own matrix. Which of these a given company may use depends on its regimes and
 * place of activity: see `validatePartF`.
 */
export const PART_F_ALLOWED_COLUMNS: Readonly<Record<PartFRow, readonly PartFColumn[]>> = {
  35: ['c6', 'c7_5', 'c12'],
  36: ['c5', 'c7_5', 'c8', 'c12', 'c16', 'corp'],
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
      (columnFitsRegime(column, families) && columnFitsArea(column, area.area)),
  );
}

/** 5% and 7.5% are Area A rates; 8%, 12% and 16% other-area rates; 6% and corporate are neutral. */
function columnFitsArea(column: PartFColumn, area: Form973AreaInput['area']): boolean {
  if (area === 'DISTRIBUTED') {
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
 * Which regime produces a rate column: 5% and 8% the special preferred enterprise; 16% the
 * preferred enterprise; 7.5% a preferred or technological one; 12% the technological one; 6% the
 * special technological one. With no active regime nothing is excluded.
 */
function columnFitsRegime(column: PartFColumn, families: readonly Form973RegimeFamily[]): boolean {
  if (families.length === 0) {
    return true;
  }
  const has = (code: Form973RegimeFamily['code']) => families.some(family => family.code === code);
  switch (column) {
    case 'c5':
    case 'c8': {
      return has('SPFE');
    }
    case 'c16': {
      return has('PFE');
    }
    case 'c7_5': {
      return has('PFE') || has('PTE');
    }
    case 'c12': {
      return has('PTE');
    }
    case 'c6': {
      return has('SPTE');
    }
    default: {
      return true;
    }
  }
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
 * For each filled cell, the first rule that fails is reported:
 *
 * 1. `disallowedCell`: the form's matrix does not allow the row and column;
 * 2. `rowNotApplicable`: row 35 or 37 for a company with no technological regime;
 * 3. `specialRateWithoutSpte`: the 6% cell of row 35 without a special technological regime;
 * 4. `areaMismatch`: an Area A rate (5%, 7.5%) outside Area A, or an other-area rate (8%, 12%, 16%)
 *    in Area A. A distributed enterprise may use both, and an unstated area counts as "other";
 * 5. `rateRegimeMismatch` (warning): a rate that none of the active regimes produces.
 *
 * With no active regime, rules 2 and 5 are skipped (nothing is known to contradict).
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
    } else if ((row === 35 || row === 37) && known && !hasTechnologyRegime(regimes)) {
      issues.push(
        issue(
          '973.partF.rowNotApplicable',
          `Row ${row} is for technological enterprises; none is active, yet ${where} holds a value.`,
          id,
        ),
      );
    } else if (row === 35 && column === 'c6' && !hasSpteRegime(regimes)) {
      issues.push(
        issue(
          '973.partF.specialRateWithoutSpte',
          'The 6% cell of row 35 needs a special preferred technological enterprise.',
          id,
        ),
      );
    } else if (!columnFitsArea(column, area.area)) {
      issues.push(
        issue(
          '973.partF.areaMismatch',
          `${where} does not fit the place of activity (${area.area ?? 'not stated'}).`,
          id,
        ),
      );
    } else if (known && !columnFitsRegime(column, regimes)) {
      issues.push(
        issue(
          '973.partF.rateRegimeMismatch',
          `${where}: none of the active regimes (${regimes.map(family => family.code).join(', ')}) is taxed at ${PART_F_COLUMN_LABELS[column]}.`,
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
 * split on its absolute value and keeps its sign.
 *
 * @param areaAShare the Area A share as a fraction, 0 to 1.
 */
export function splitByAreaShare(
  amount: number,
  areaAShare: number,
): { areaA: number; other: number } {
  const sign = Math.sign(amount);
  const whole = Math.round(Math.abs(amount));
  const smallerShare = Math.min(areaAShare, 1 - areaAShare);
  // The epsilon keeps a share like 0.15 of 10 (1.4999999999999998 in floating point) at 1.5.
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
   * preferred enterprise it is the preferred income of row 36.
   */
  taxableIncomeAmount: number;
  /**
   * The sort code 991 income (`taxAmounts.specialTaxableIncome.amount`): taxed at the regular rate,
   * so it is row 38 in the corporate column.
   */
  specialTaxableIncomeAmount: number;
  /**
   * The statutory rates (percent) of the regime in each area, from `statutoryTaxRateOf`. A company
   * in Area A uses `areaA`, outside it `other`, and a distributed one both.
   */
  statutoryRates: { areaA: number | null; other: number | null };
  /** Overrides by cell ID (`F.r36.c7_5`, `F.total.c7_5`); only numbers are used. */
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
}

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
 *   other-area columns by the Area A share (`splitByAreaShare`).
 * - **Row 38** = the sort code 991 income, in מס חברות.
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

  if (hasTechnologyRegime(regimes)) {
    issues.push(
      issue(
        '973.partF.technologyRowsPending',
        'Rows 35 and 37 and the production attribution of row 36 are not computed yet; no default split was made.',
        partFCellId(35, 'c12'),
      ),
    );
  } else {
    placePreferredIncome(computed, input, issues);
    const special = roundHalfAwayFromZero(finiteOrNull(input.specialTaxableIncomeAmount) ?? 0);
    if (special !== 0) {
      setAmount(computed, 38, 'corp', special);
    }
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
  return { cells, issues, amounts, totals, grandTotal };
}

function numericOverride(overrides: Form973CellOverrides, id: string): number | undefined {
  if (!Object.hasOwn(overrides, id)) {
    return undefined;
  }
  const value = overrides[id];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** Places the row 36 default (preferred enterprise) into `computed`. */
function placePreferredIncome(
  computed: PartFAmounts,
  input: PartFInput,
  issues: Form973Issue[],
): void {
  const income = finiteOrNull(input.taxableIncomeAmount) ?? 0;
  if (roundHalfAwayFromZero(income) === 0) {
    return;
  }
  const { area, statutoryRates } = input;
  const columnFor = (rate: number | null, areaName: string): PartFColumn | null => {
    const column = partFColumnForRate(rate);
    if (column === null || !isPartFCellAllowed(36, column)) {
      issues.push(
        issue(
          '973.partF.noRateColumn',
          `The statutory rate ${rate === null ? '(unknown)' : `${rate}%`} for ${areaName} has no row 36 column, so the amount was not placed.`,
          partFCellId(36, 'corp'),
        ),
      );
      return null;
    }
    return column;
  };

  if (area.area === 'DISTRIBUTED') {
    const share = finiteOrNull(area.areaAShare);
    if (share === null || share <= 0 || share >= 1) {
      issues.push(
        issue(
          '973.partF.distributedShareMissing',
          'The Area A share of the distributed enterprise is missing or invalid, so row 36 was not split.',
          partFCellId(36, 'corp'),
        ),
      );
      return;
    }
    const split = splitByAreaShare(income, share);
    const areaAColumn = columnFor(statutoryRates.areaA, 'Area A');
    const otherColumn = columnFor(statutoryRates.other, 'the other area');
    if (areaAColumn !== null && split.areaA !== 0) {
      setAmount(computed, 36, areaAColumn, split.areaA);
    }
    if (otherColumn !== null && split.other !== 0) {
      setAmount(computed, 36, otherColumn, split.other);
    }
    return;
  }

  const inAreaA = area.area === 'AREA_A';
  const column = columnFor(
    inAreaA ? statutoryRates.areaA : statutoryRates.other,
    inAreaA ? 'Area A' : 'the area outside Area A',
  );
  if (column !== null) {
    setAmount(computed, 36, column, roundHalfAwayFromZero(income));
  }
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
}

export interface PartFReconciliation {
  /** `taxableIncomeAmount + specialTaxableIncomeAmount`. */
  expected: number;
  /** `partFTotal − expected`. */
  difference: number;
  withinTolerance: boolean;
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
 * `973.partF.totalMismatch` warning.
 */
export function reconcilePartFTotal(input: PartFReconciliationInput): PartFReconciliation {
  const tolerance = input.tolerance ?? PART_F_RECONCILIATION_TOLERANCE;
  const expected = input.taxableIncomeAmount + input.specialTaxableIncomeAmount;
  const difference = input.partFTotal - expected;
  const withinTolerance = Math.abs(difference) <= tolerance;
  return {
    expected,
    difference,
    withinTolerance,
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
