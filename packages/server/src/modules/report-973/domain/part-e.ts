import { computedCell, finiteOrNull, roundHalfAwayFromZero } from './cells.js';
import { PART_E_ROW_LABELS, partECellId } from './form-layout.js';
import { issue, type Form973Issue } from './rules.js';
import {
  PART_E_ROWS,
  type Form973Cell,
  type Form973CellOverrides,
  type Form973CellSource,
  type PartERow,
} from './types.js';

/**
 * A Part E measurement. A bare number (or `null` for "not known") is taken as computed from system
 * data; use the object form to mark a value a person typed into the profile.
 */
export type PartEMeasure =
  | number
  | null
  | { value: number | null; source: Extract<Form973CellSource, 'COMPUTED' | 'INPUT'> };

/** The three measurements a Part E row is built from. */
export interface PartERowInput {
  /**
   * The two-year average as the profile stores it (one value per row). When given, it takes
   * precedence over `baselineYear1` and `baselineYear2`: the baseline cell is an INPUT cell and no
   * per-year "missing" issue is raised. A `null` measure (or an absent field) means "not given".
   */
  baseline?: PartEMeasure;
  /** The first of the two tax years before the first year with a technological/preferred enterprise. */
  baselineYear1: PartEMeasure;
  /** The second of those two years. */
  baselineYear2: PartEMeasure;
  /** The tax year. */
  taxYear: PartEMeasure;
}

/** The three year slots of a Part E row: the two baseline years and the tax year. */
export const PART_E_YEAR_SLOTS = ['baselineYear1', 'baselineYear2', 'taxYear'] as const;

/** A year slot of a Part E row (`baselineYear1`, `baselineYear2` or `taxYear`). */
export type PartEYearSlot = (typeof PART_E_YEAR_SLOTS)[number];

/**
 * How much of one calendar year the salary records behind the books figures cover: the year (the
 * issue message names it) and the number of distinct calendar months of it that have at least one
 * salary record (0 to 12). `monthsCovered` is `null` when it is not known.
 */
export interface PartEYearCoverage {
  year: number;
  monthsCovered: number | null;
  /**
   * Salary rows of the year that rows (31) and (33) left out because the worker's kind is not an
   * Israeli employee: the number of rows, and of distinct workers. Absent when nothing was left out.
   * `unclassifiedWorkers` is the number of distinct workers with no worker record, which were
   * counted as Israeli employees (legacy rows).
   */
  excluded?: { rows: number; workers: number; unclassifiedWorkers?: number };
  /** Distinct controlling shareholders (בעל שליטה) whose rows are counted in the year. */
  controllingShareholders?: number;
}

/**
 * Salary-record coverage of each year slot, for `973.partE.partialYear`. A slot that is absent or
 * `null` is unknown: nothing is raised for it.
 */
export type PartECoverage = Partial<Record<PartEYearSlot, PartEYearCoverage | null>>;

export interface PartEInput {
  /** (31) employees in Israel, (32) employees in the group, (33) and (34) their salaries. */
  rows: Readonly<Record<PartERow, PartERowInput>>;
  /**
   * Optional. The months of each year slot covered by the salary records the computed figures came
   * from. A year covered for only 1 to 11 months warns that the figures may be understated; months
   * without records can be genuine, so the figure is still used.
   */
  coverage?: PartECoverage;
  /** Cell overrides; only numeric `E.…` overrides are used. */
  overrides?: Form973CellOverrides;
}

/** The values of a row after overrides (`null` = blank). */
export interface PartERowValues {
  baseline: number | null;
  year: number | null;
  changeAmount: number | null;
  /** In percent, rounded to 2 decimals: 12.5 means +12.5%. */
  changeRate: number | null;
}

export interface PartEResult {
  cells: Form973Cell[];
  issues: Form973Issue[];
  values: Readonly<Record<PartERow, PartERowValues>>;
}

/**
 * The two tax years that make the baseline (footnote 28): the two years before the first tax year
 * in which the company had a technological or preferred enterprise.
 */
export function partEBaselineYears(firstBenefitYear: number): [number, number] {
  return [firstBenefitYear - 2, firstBenefitYear - 1];
}

/** Headcounts keep two decimals (weighted annual headcount); salaries are whole shekels. */
function decimalsOf(row: PartERow): number {
  return row === 31 || row === 32 ? 2 : 0;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return roundHalfAwayFromZero(value * factor) / factor;
}

function measureOf(measure: PartEMeasure): {
  value: number | null;
  source: 'COMPUTED' | 'INPUT';
} {
  if (measure !== null && typeof measure === 'object') {
    return { value: finiteOrNull(measure.value), source: measure.source };
  }
  return { value: finiteOrNull(measure), source: 'COMPUTED' };
}

function numericOverride(overrides: Form973CellOverrides, id: string): number | undefined {
  if (!Object.hasOwn(overrides, id)) {
    return undefined;
  }
  const value = overrides[id];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * Part E (activity scope): for each of rows (31) to (34), the two-year average (28), the tax-year
 * value, the change amount (29) and the change rate (30).
 *
 * - The baseline is the average of the two baseline years (an INPUT cell when both years are
 *   INPUT measures). A year that is not known leaves the
 *   baseline, and so the change cells, blank, with a warning. A given `baseline` (the profile's
 *   stored two-year average) takes precedence over both years: an INPUT cell, and no per-year
 *   "missing" issue.
 * - All figures are rounded as they print (headcounts to 2 decimals, salaries to whole shekels),
 *   and the change is computed from the printed figures, so the form adds up as printed.
 * - Change amount = tax year − baseline. Change rate = change / baseline, in percent with 2
 *   decimals. A baseline of 0 leaves the rate blank (`null`) with a warning: the rate is undefined,
 *   not 0 and not infinite.
 * - An override of the baseline or of the tax-year cell feeds the cells derived from it; an
 *   override of the change cells replaces only that cell (the others keep their computed chain).
 * - A year slot whose salary records cover 1 to 11 months (`input.coverage`) raises
 *   `973.partE.partialYear` once, naming the rows whose printed figure uses a computed value of
 *   that slot. A figure that does not come from the books for that slot (an INPUT measure, the
 *   profile baseline, an override of the cell) is not affected.
 */
export function buildPartE(input: PartEInput): PartEResult {
  const overrides = input.overrides ?? {};
  const cells: Form973Cell[] = [];
  const issues: Form973Issue[] = [];
  const values = {} as Record<PartERow, PartERowValues>;
  // The cells that print a books figure of each year slot, for the partial-year warning.
  const booksCells: Record<PartEYearSlot, { row: PartERow; id: string }[]> = {
    baselineYear1: [],
    baselineYear2: [],
    taxYear: [],
  };

  for (const row of PART_E_ROWS) {
    const decimals = decimalsOf(row);
    const label = PART_E_ROW_LABELS[row];
    const rowInput = input.rows[row];
    const year1 = measureOf(rowInput.baselineYear1);
    const year2 = measureOf(rowInput.baselineYear2);
    const taxYear = measureOf(rowInput.taxYear);
    const baselineId = partECellId(row, 'baseline');
    const yearId = partECellId(row, 'year');
    const changeAmountId = partECellId(row, 'changeAmount');
    const changeRateId = partECellId(row, 'changeRate');

    // A baseline given as one figure (the profile's two-year average) wins over the two years.
    const givenBaseline =
      rowInput.baseline === undefined ? null : finiteOrNull(measureOf(rowInput.baseline).value);
    const yearMeasures: (readonly [string, { value: number | null }, string])[] = [
      ['tax year', taxYear, yearId],
    ];
    if (givenBaseline === null) {
      yearMeasures.unshift(
        ['first baseline year', year1, baselineId],
        ['second baseline year', year2, baselineId],
      );
    }
    if (givenBaseline !== null) {
      yearMeasures.unshift(['baseline', { value: givenBaseline }, baselineId]);
    }
    // Negative headcounts and salaries are data errors; the figures are still carried through.
    for (const [name, measure, id] of yearMeasures) {
      if (measure.value !== null && measure.value < 0) {
        issues.push(
          issue('973.partE.negativeValue', `${label}: the ${name} value is negative.`, id),
        );
      }
    }

    let computedBaseline: number | null = null;
    if (givenBaseline === null) {
      if (year1.value !== null && year2.value !== null) {
        computedBaseline = roundTo((year1.value + year2.value) / 2, decimals);
      }
    } else {
      computedBaseline = roundTo(givenBaseline, decimals);
    }
    const computedYear = taxYear.value === null ? null : roundTo(taxYear.value, decimals);

    const baselineOverride = numericOverride(overrides, baselineId);
    const yearOverride = numericOverride(overrides, yearId);
    const baseline = baselineOverride ?? computedBaseline;
    const year = yearOverride ?? computedYear;

    // A books figure is used when it is computed, present, and what the cell prints.
    const baselineFromBooks =
      givenBaseline === null && baselineOverride === undefined && computedBaseline !== null;
    for (const [slot, measure] of [
      ['baselineYear1', year1],
      ['baselineYear2', year2],
    ] as const) {
      if (baselineFromBooks && measure.source === 'COMPUTED' && measure.value !== null) {
        booksCells[slot].push({ row, id: baselineId });
      }
    }
    if (yearOverride === undefined && taxYear.source === 'COMPUTED' && taxYear.value !== null) {
      booksCells.taxYear.push({ row, id: yearId });
    }

    if (baselineOverride === undefined && computedBaseline === null) {
      const missing = [
        year1.value === null ? 'first' : null,
        year2.value === null ? 'second' : null,
      ]
        .filter(Boolean)
        .join(' and ');
      issues.push(
        issue(
          '973.partE.valueMissing',
          `${label}: the ${missing} baseline year value is missing, so the two-year average is blank.`,
          baselineId,
        ),
      );
    }
    if (yearOverride === undefined && computedYear === null) {
      issues.push(
        issue('973.partE.valueMissing', `${label}: the tax year value is missing.`, yearId),
      );
    }

    const computedChange =
      baseline === null || year === null ? null : roundTo(year - baseline, decimals);
    const changeRateOverride = numericOverride(overrides, changeRateId);
    let computedRate: number | null = null;
    if (computedChange !== null && baseline !== null) {
      if (baseline !== 0) {
        computedRate = roundTo((computedChange / baseline) * 100, 2);
      } else if (changeRateOverride === undefined) {
        // With the rate overridden, a person already answered it: nothing to warn about.
        issues.push(
          issue(
            '973.partE.zeroBaseline',
            `${label}: the two-year average is 0, so the change rate is undefined.`,
            changeRateId,
          ),
        );
      }
    }

    const changeAmountOverride = numericOverride(overrides, changeAmountId);
    const changeAmount = changeAmountOverride ?? computedChange;
    const changeRate = changeRateOverride ?? computedRate;

    // The cells. `computedValue` of a derived cell is what the chain gives before its own override;
    // the baseline cell's is the average of the two years even when the baseline itself is overridden.
    cells.push(
      withOverride(
        // A given baseline, or an average of two figures a person typed, is theirs: an INPUT cell,
        // like the tax year.
        givenBaseline !== null || (year1.source === 'INPUT' && year2.source === 'INPUT')
          ? { id: baselineId, value: computedBaseline, source: 'INPUT', computedValue: null }
          : computedCell(baselineId, computedBaseline),
        baselineOverride,
      ),
      withOverride(
        taxYear.source === 'INPUT'
          ? { id: yearId, value: computedYear, source: 'INPUT', computedValue: null }
          : computedCell(yearId, computedYear),
        yearOverride,
      ),
      withOverride(computedCell(changeAmountId, computedChange), changeAmountOverride),
      withOverride(computedCell(changeRateId, computedRate), changeRateOverride),
    );
    values[row] = { baseline, year, changeAmount, changeRate };
  }

  // Salary records that cover only part of a year understate the figures computed from them.
  const slotNames: Record<PartEYearSlot, string> = {
    baselineYear1: 'first baseline year',
    baselineYear2: 'second baseline year',
    taxYear: 'tax year',
  };
  for (const slot of PART_E_YEAR_SLOTS) {
    const coverage = input.coverage?.[slot];
    const affected = booksCells[slot];
    if (coverage === null || coverage === undefined || affected.length === 0) {
      continue;
    }
    const rowLabels = affected.map(found => PART_E_ROW_LABELS[found.row]).join(', ');
    const months = coverage.monthsCovered;
    if (typeof months === 'number' && Number.isInteger(months) && months >= 1 && months <= 11) {
      // The profile has no Israel tax-year figure to enter, only the two-year average of the baseline.
      const remedy =
        slot === 'taxYear'
          ? "check that each month's payroll run is finalized, or that its salary records were imported, or override the cell if the months without records are genuine"
          : "check that each month's payroll run is finalized, or that its salary records were imported, or enter the two-year average in the profile's Part E baseline (or override the cell)";
      issues.push(
        issue(
          '973.partE.partialYear',
          `Salary records cover ${months} of 12 months of ${coverage.year} (the ${slotNames[slot]}), so the figures computed from them may be understated: ${rowLabels}. Please ${remedy}.`,
          affected[0]!.id,
        ),
      );
    }
    const { excluded, controllingShareholders } = coverage;
    const left = excluded !== undefined && excluded.rows > 0 ? excluded : undefined;
    const unclassified = excluded?.unclassifiedWorkers ?? 0;
    if (left !== undefined || unclassified > 0) {
      const parts: string[] = [];
      if (left !== undefined) {
        parts.push(
          `${left.rows} salary ${left.rows === 1 ? 'row' : 'rows'} of ${left.workers} ${left.workers === 1 ? 'worker' : 'workers'} whose kind is not Israeli employee ${left.rows === 1 ? 'was' : 'were'} left out of ${rowLabels} for ${coverage.year} (the ${slotNames[slot]})`,
        );
      }
      if (unclassified > 0) {
        parts.push(
          `${unclassified} ${unclassified === 1 ? 'worker has' : 'workers have'} no worker record, so ${unclassified === 1 ? 'its' : 'their'} salary rows of ${coverage.year} (the ${slotNames[slot]}) were counted as Israeli employees`,
        );
      }
      issues.push(
        issue(
          '973.partE.workersExcluded',
          `${parts.join('; ')}. Please check the workers' kinds, or override the cell if the figure is wrong.`,
          affected[0]!.id,
        ),
      );
    }
    if (typeof controllingShareholders === 'number' && controllingShareholders > 0) {
      issues.push(
        issue(
          '973.partE.controllingShareholdersIncluded',
          `${controllingShareholders} controlling ${controllingShareholders === 1 ? 'shareholder is' : 'shareholders are'} included in ${rowLabels} for ${coverage.year} (the ${slotNames[slot]}), pending the accountant's decision on whether they count.`,
          affected[0]!.id,
        ),
      );
    }
  }

  // The group includes Israel: rows (32) and (34) cannot be below rows (31) and (33).
  for (const [groupRow, israelRow] of [
    [32, 31],
    [34, 33],
  ] as const) {
    for (const column of ['baseline', 'year'] as const) {
      const group = values[groupRow][column];
      const israel = values[israelRow][column];
      if (group !== null && israel !== null && group < israel) {
        issues.push(
          issue(
            '973.partE.groupBelowIsrael',
            `${PART_E_ROW_LABELS[groupRow]} (${group}) is below ${PART_E_ROW_LABELS[israelRow]} (${israel}).`,
            partECellId(groupRow, column),
          ),
        );
      }
    }
  }

  return { cells, issues, values };
}

function withOverride(cell: Form973Cell, override: number | undefined): Form973Cell {
  return override === undefined
    ? cell
    : { id: cell.id, value: override, source: 'OVERRIDE', computedValue: cell.computedValue };
}
