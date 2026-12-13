import { computedCell, finiteOrNull, roundToDecimals } from './cells.js';
import {
  evaluateEligibility,
  type EligibilityFacts,
  type EligibilityResult,
} from './eligibility.js';
import {
  PART_B_OVER_75,
  PART_B_OVER_200,
  PART_B_ROW_LABELS,
  PART_B_YEAR_OFFSETS,
  partBCellId,
} from './form-layout.js';
import { hasTechnologyRegime } from './regime.js';
import { issue, type Form973Issue } from './rules.js';
import {
  PART_B_YEAR_COLUMNS,
  type Form973Cell,
  type Form973CellOverrides,
  type Form973RegimeFamily,
  type PartBColumn,
  type PartBRow,
  type PartBYearColumn,
} from './types.js';

/**
 * Row 12 prints "מעל 75" when the R&D expenses exceed this (NIS) in each of the years: section
 * 51כד(1), "עלו על 75 מיליון שקלים חדשים בשנה", more than, so strictly `>`.
 */
export const RD_OVER_75_THRESHOLD = 75_000_000;

/**
 * Row 15 prints "מעל 200" when the enterprise has at least this many R&D employees: section
 * 51כד(2)(א), "200 עובדים כאמור או יותר", so `>=`.
 */
export const RD_EMPLOYEES_OVER_200_THRESHOLD = 200;

/** Floating-point slack when comparing weighted headcounts. */
const HEADCOUNT_EPSILON = 1e-9;

/**
 * What the books and the payroll say about one calendar year. `null` is "not known": the books do
 * not cover the year, or a figure cannot be told. The domain never turns it into 0.
 */
export interface PartBYearFigures {
  /** Row 10: revenue from the business activity, NIS (the P&L revenue line, unrounded). */
  revenue: number | null;
  /**
   * Row 11: R&D expenses per GAAP, NIS, as a **positive** amount (the P&L's R&D line is negative).
   * Not used for the tax year (row 11 is crossed out there).
   */
  rdExpenses: number | null;
  /** Row 13: the weighted annual headcount (employee-months × job percentage / 12), unrounded. */
  headcount: number | null;
  /**
   * Why the year's figures may cover only part of a calendar year, when the loader can tell
   * (`973.partB.partialYear`, INFO). Nothing is annualised: a person decides with an override.
   */
  partial?: {
    /** The company was incorporated on this ISO date, within the year and not on 1 January. */
    incorporatedOn?: string;
    /** The salary records cover this many months (1 to 11) of the year. */
    salaryMonths?: number;
  };
}

export interface PartBInput {
  taxYear: number;
  /** The families of the regimes active in the year: Part B is for PTE / SPTE only. */
  regimes: readonly Form973RegimeFamily[];
  /**
   * The figures of the calendar years Y-4 to Y, keyed by year. A year with no entry is not known.
   * Other years are ignored.
   */
  years: Readonly<Partial<Record<number, PartBYearFigures>>>;
  /**
   * Row 14: employees whose entire salary is recorded as R&D expense, in the tax year (the
   * weighted headcount of those employees, unrounded). `null` = cannot be told.
   */
  rdEmployees: number | null;
  /**
   * Where `rdEmployees` came from, when the loader can tell (row 14). `FLAGGED`: the workers'
   * R&D flags. `ALL_SALARY_IN_RD`: no worker states the flag, but the salary expense posts to an R&D
   * sort code, so every employee is counted as an R&D employee (INFO
   * `973.partB.rdEmployeesDerived`). `UNSTATED`: no worker states the flag and the salary expense
   * is not under an R&D sort code (or the books could not say), so `rdEmployees` is `null` (WARNING
   * `973.partB.rdEmployeesUnstated`). Omitted: no statement is made about the source.
   */
  rdEmployeesBasis?: 'FLAGGED' | 'ALL_SALARY_IN_RD' | 'UNSTATED';
  /**
   * With basis `FLAGGED`: the employees of the tax year whose flag is not stated, next to others
   * whose flag is. They are counted as not R&D (WARNING `973.partB.rdEmployeesPartlyStated`).
   */
  rdEmployeesUnflagged?: { workers: number; names: readonly string[] };
  /**
   * Whether the gross salary of the tax year is booked under R&D sort codes (920 to 925, 930, 931):
   * `true` (all of it) or `false` (none of it); `null` when it cannot be said (the books were not
   * read, or the salary is split between R&D and other sort codes). Omitted is `null`. With it, a
   * headcount that cannot agree with the salary expense is reported
   * (`973.partB.rdSalaryMismatch`).
   */
  salaryInRd?: boolean | null;
  /**
   * Where `salaryInRd` came from, for the messages. `LEDGER`: the gross-salary lines of the year's
   * salary charges. `SETTING`: the salary expense category of the settings, because the year's
   * salary charges have no ledger records. `MIXED`: the lines are split between R&D and other sort
   * codes (`salaryInRd` is `null`). Omitted: not known.
   */
  salaryBasis?: 'LEDGER' | 'SETTING' | 'MIXED';
  /**
   * The first year of activity (the incorporation year, or a later first year the loader found).
   * Growth (rows 16 and 17) is measured from Y-4, or from this year when it is later. `null` = not
   * known: the base is Y-4.
   */
  firstActivityYear: number | null;
  /** Fields 3 and 4 of Part A, for the eligibility tests (`eligibilityFactsFromPartA`). */
  facts: EligibilityFacts;
  /**
   * Cell overrides, already checked: use `checkOverrides` first (it drops invalid values), as
   * `buildForm973` does. A cell derived from an overridden cell is computed from the override.
   */
  overrides?: Form973CellOverrides;
}

/**
 * A Part B figure after overrides, by row and column: unrounded (the form prints headcounts and
 * rates with one decimal, but a rate is computed from the real figures and a threshold is met by
 * the real ratio). A rate cell can hold the text "מעל 75" / "מעל 200". `null` is a blank cell.
 */
export type PartBValues = Readonly<
  Record<PartBRow, Readonly<Partial<Record<PartBColumn, number | string | null>>>>
>;

export interface PartBResult {
  /**
   * `false` for a company with no technological regime: the part is crossed out and nothing is
   * built or raised.
   */
  applicable: boolean;
  /** The open cells of the part, in row order (empty when not applicable). */
  cells: Form973Cell[];
  issues: Form973Issue[];
  /** The figures behind the cells (`null` when not applicable). */
  values: PartBValues | null;
  eligibility: EligibilityResult | null;
}

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

type Num = number | null;

/** A figure the part works with: what it is after overrides, and the cell that prints it. */
interface Slot {
  exact: Num;
  cell: Form973Cell;
}

function overrideOf(
  overrides: Form973CellOverrides,
  id: string,
  text?: string,
): number | string | undefined {
  if (!Object.hasOwn(overrides, id)) {
    return undefined;
  }
  const value = overrides[id];
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  return text !== undefined && value === text ? value : undefined;
}

function withOverride(cell: Form973Cell, override: number | string | undefined): Form973Cell {
  return override === undefined
    ? cell
    : { id: cell.id, value: override, source: 'OVERRIDE', computedValue: cell.computedValue };
}

/** A cell the caller supplied (revenue, R&D, headcount): rounded for print, exact for the maths. */
function inputSlot(id: string, raw: Num, decimals: number, overrides: Form973CellOverrides): Slot {
  const known = finiteOrNull(raw);
  const override = overrideOf(overrides, id);
  const cell = withOverride(
    computedCell(id, known === null ? null : roundToDecimals(known, decimals)),
    override,
  );
  return { exact: typeof override === 'number' ? override : known, cell };
}

/** A cell derived from other figures: the printed value rounds `computed`, an override replaces it. */
function derivedSlot(
  id: string,
  computed: Num,
  decimals: number,
  overrides: Form973CellOverrides,
): Slot {
  const override = overrideOf(overrides, id);
  const printed = computed === null ? null : roundToDecimals(computed, decimals);
  return {
    exact: typeof override === 'number' ? override : computed,
    cell: withOverride(computedCell(id, printed), override),
  };
}

/** A rate cell that can also print a text ("מעל 75", "מעל 200"); `exact` is the number or the text. */
function rateSlot(
  id: string,
  computed: number | string | null,
  overrides: Form973CellOverrides,
  text: string,
): { exact: number | string | null; cell: Form973Cell } {
  const override = overrideOf(overrides, id, text);
  const printed = typeof computed === 'number' ? roundToDecimals(computed, 1) : computed;
  return { exact: override ?? computed, cell: withOverride(computedCell(id, printed), override) };
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** The mean of the figures, or `null` when one is blank. */
function meanOf(values: readonly Num[]): Num {
  return values.every(value => value !== null)
    ? sum(values as readonly number[]) / values.length
    : null;
}

const AVERAGE_YEARS = [
  'yMinus3',
  'yMinus2',
  'yMinus1',
] as const satisfies readonly PartBYearColumn[];

/** A number for a message: at most two decimals, thousands separated. */
function formatNumber(value: number): string {
  return Number(value.toFixed(2)).toLocaleString('en-US');
}

function yearNameOf(taxYear: number, column: PartBYearColumn): string {
  const offset = PART_B_YEAR_OFFSETS[column];
  return `${taxYear + offset} (${offset === 0 ? 'the tax year' : `tax year ${offset}`})`;
}

/**
 * What the salary-in-R&D statement rests on, and what it does not see: only the salary charges'
 * own lines are classified, so a reclassification booked in another charge (a year-end allocation
 * of salary to R&D, say) is not seen.
 */
function salaryBasisNote(basis: PartBInput['salaryBasis']): string {
  switch (basis) {
    case 'LEDGER':
      return "This is read from the gross-salary lines of the year's salary charges; reclassification charges outside them (a year-end allocation, say) are not seen.";
    case 'SETTING':
      return "The year's salary charges have no ledger records, so this is read from the salary expense category of the settings, which may differ from how the year was booked.";
    case 'MIXED':
      return "The gross-salary lines of the year's salary charges are split between R&D and other sort codes; reclassification charges outside them are not seen.";
    default:
      return '';
  }
}

// ---------------------------------------------------------------------------------------------
// Part B
// ---------------------------------------------------------------------------------------------

/**
 * Part B (eligibility of a technological enterprise), rows 10 to 17.
 *
 * - **Applicability**: only for a technological regime (PTE / SPTE). For anything else the part is
 *   crossed out: no cells, no issues.
 * - **Rows 10, 11, 13, 14** come from the caller's figures. Revenue and R&D print in whole shekels,
 *   headcounts with one decimal; every rate is computed from the unrounded figures. A year with no
 *   figure is a blank cell, never 0 (`973.partB.missingYear`, one issue per year, with the remedy:
 *   override the cell).
 * - **Averages** (rows 10 and 11) are over the three years before the tax year. One blank year
 *   leaves the average blank. An enterprise established within those three years is averaged over
 *   the years from its establishment (`firstActivityYear`; section 51כד(1)), with
 *   `973.partB.shortAveragePeriod` (INFO); a year before it is not a missing year and raises no
 *   `973.partB.missingYear`.
 * - **Row 12** = average R&D / average revenue, as a percent with one decimal; the text "מעל 75"
 *   when the R&D expenses exceed NIS 75M in each of the (active) years. **Row 15** = R&D employees /
 *   employees of the tax year; the text "מעל 200" from 200 R&D employees. A zero or negative
 *   denominator leaves the rate blank with `973.partB.zeroBase`.
 * - **Rows 16 and 17** (growth) use a fixed base: for each of Y-3, Y-2 and Y-1,
 *   `value(N) / value(base) − 100%`, where the base is Y-4, or the first year of activity when
 *   that is later (a year before the base has no growth). The average is the mean of the three
 *   rates. They are printed even where the minimum headcount or revenue is not met: the minimum only
 *   decides eligibility. A zero or negative base leaves the rates blank with `973.partB.zeroBase`; a blank base is a
 *   missing year.
 * - **Overrides** replace a cell; the cells derived from it are recomputed from the override (an
 *   overridden revenue changes the average, row 12 and the growth), and `computedValue` of a
 *   derived cell is what its own formula gives from those figures.
 * - **Eligibility** (`evaluateEligibility`) reads the final figures.
 * - `973.partB.impossibleValue` (ERROR): a negative headcount, or more R&D employees than employees.
 */
export function buildPartB(input: PartBInput): PartBResult {
  if (!hasTechnologyRegime(input.regimes)) {
    return { applicable: false, cells: [], issues: [], values: null, eligibility: null };
  }
  const { taxYear } = input;
  const overrides = input.overrides ?? {};
  const issues: Form973Issue[] = [];
  const cells: Form973Cell[] = [];
  const yearOf = (column: PartBYearColumn) => taxYear + PART_B_YEAR_OFFSETS[column];
  const figuresOf = (column: PartBYearColumn): PartBYearFigures | undefined => {
    const year = yearOf(column);
    return Object.hasOwn(input.years, year) ? input.years[year] : undefined;
  };

  // Rows 10, 11 and 13, and row 14: the caller's figures.
  const revenue = {} as Record<PartBYearColumn, Slot>;
  const rdExpenses = {} as Record<Exclude<PartBYearColumn, 'year'>, Slot>;
  const headcount = {} as Record<PartBYearColumn, Slot>;
  for (const column of PART_B_YEAR_COLUMNS) {
    const figures = figuresOf(column);
    revenue[column] = inputSlot(partBCellId(10, column), figures?.revenue ?? null, 0, overrides);
    headcount[column] = inputSlot(
      partBCellId(13, column),
      figures?.headcount ?? null,
      1,
      overrides,
    );
    if (column !== 'year') {
      rdExpenses[column] = inputSlot(
        partBCellId(11, column),
        figures?.rdExpenses ?? null,
        0,
        overrides,
      );
    }
  }
  const rdEmployees = inputSlot(partBCellId(14, 'year'), input.rdEmployees, 1, overrides);

  // Averages of rows 10 and 11 over the years before the tax year that the enterprise was active
  // in (section 51כד(1): an enterprise established within the three years is judged over the
  // period from its establishment). A year before activity is not a missing year.
  const firstYear = finiteOrNull(input.firstActivityYear);
  const isActive = (column: PartBYearColumn) => firstYear === null || yearOf(column) >= firstYear;
  const activeYears = AVERAGE_YEARS.filter(column => isActive(column));
  const averageOver = (exacts: (column: (typeof AVERAGE_YEARS)[number]) => Num): Num =>
    activeYears.length === 0 ? null : meanOf(activeYears.map(column => exacts(column)));
  const revenueAverage = derivedSlot(
    partBCellId(10, 'avg'),
    averageOver(column => revenue[column].exact),
    0,
    overrides,
  );
  const rdAverage = derivedSlot(
    partBCellId(11, 'avg'),
    averageOver(column => rdExpenses[column].exact),
    0,
    overrides,
  );
  if (firstYear !== null && firstYear > taxYear - 3) {
    const period = activeYears.map(column => yearOf(column));
    // An override of a cell before the first year of activity is printed, but nothing uses it.
    const ignoredOverrides = ([10, 11, 13] as const).flatMap(row =>
      PART_B_YEAR_COLUMNS.filter(
        column => yearOf(column) < firstYear && !(row === 11 && column === 'year'),
      )
        .map(column => partBCellId(row, column))
        .filter(id => overrideOf(overrides, id) !== undefined),
    );
    const ignored =
      ignoredOverrides.length === 0
        ? ''
        : ` The overrides of ${ignoredOverrides.join(', ')} are printed but not used by the averages or the growth rows.`;
    issues.push(
      issue(
        '973.partB.shortAveragePeriod',
        (period.length === 0
          ? `The enterprise started in ${firstYear}, so there is no year before the tax year to average: the averages of rows 10 and 11 and the R&D rate of row 12 are blank (section 51כד(1) judges an enterprise established within the three years over the period since its establishment).`
          : `The enterprise started in ${firstYear}, within the three years before the tax year, so the averages of rows 10 and 11 and the R&D rate of row 12 cover ${period.join(', ')} only (section 51כד(1)). The years before ${firstYear} are not missing years.`) +
          ` The growth rows 16 and 17 are blank for the years before ${firstYear}, which is their base.${ignored}`,
        partBCellId(12, 'avg'),
      ),
    );
  }

  // Row 12: the R&D rate, or "מעל 75".
  const rdRateId = partBCellId(12, 'avg');
  // "מעל 75": the R&D expenses exceed NIS 75M in each of the active years (strictly more).
  const rdYears = activeYears.map(column => rdExpenses[column].exact);
  let rdRateComputed: number | string | null = null;
  if (
    rdYears.length > 0 &&
    rdYears.every(value => value !== null && value > RD_OVER_75_THRESHOLD)
  ) {
    rdRateComputed = PART_B_OVER_75;
  } else if (rdAverage.exact !== null && revenueAverage.exact !== null) {
    if (revenueAverage.exact <= 0) {
      if (overrideOf(overrides, rdRateId, PART_B_OVER_75) === undefined) {
        issues.push(
          issue(
            '973.partB.zeroBase',
            `${PART_B_ROW_LABELS[12]}: the average revenue (row 10) is ${revenueAverage.exact === 0 ? '0' : `negative (${formatNumber(revenueAverage.exact)})`}, so the rate is undefined and left blank.`,
            rdRateId,
          ),
        );
      }
    } else {
      rdRateComputed = (rdAverage.exact * 100) / revenueAverage.exact;
    }
  }
  const rdRate = rateSlot(rdRateId, rdRateComputed, overrides, PART_B_OVER_75);

  // Row 15: the R&D employee rate, or "מעל 200".
  const rdEmployeeRateId = partBCellId(15, 'year');
  let rdEmployeeRateComputed: number | string | null = null;
  if (rdEmployees.exact !== null && rdEmployees.exact >= RD_EMPLOYEES_OVER_200_THRESHOLD) {
    rdEmployeeRateComputed = PART_B_OVER_200;
  } else if (rdEmployees.exact !== null && headcount.year.exact !== null) {
    if (headcount.year.exact <= 0) {
      if (overrideOf(overrides, rdEmployeeRateId, PART_B_OVER_200) === undefined) {
        issues.push(
          issue(
            '973.partB.zeroBase',
            `${PART_B_ROW_LABELS[15]}: the headcount of the tax year (row 13) is ${headcount.year.exact === 0 ? '0' : 'negative'}, so the rate is undefined and left blank.`,
            rdEmployeeRateId,
          ),
        );
      }
    } else {
      rdEmployeeRateComputed = (rdEmployees.exact * 100) / headcount.year.exact;
    }
  }
  const rdEmployeeRate = rateSlot(
    rdEmployeeRateId,
    rdEmployeeRateComputed,
    overrides,
    PART_B_OVER_200,
  );

  // Rows 16 and 17: growth against a fixed base.
  const baseYear = Math.max(taxYear - 4, input.firstActivityYear ?? Number.NEGATIVE_INFINITY);
  const baseColumn = PART_B_YEAR_COLUMNS.find(column => yearOf(column) === baseYear);
  function growthRow(row: 16 | 17, levels: Record<PartBYearColumn, Slot>) {
    const base = baseColumn === undefined ? null : levels[baseColumn].exact;
    const rateCells: Form973Cell[] = [];
    const rates = {} as Record<(typeof AVERAGE_YEARS)[number], Num>;
    let zeroBaseUsed = false;
    for (const column of AVERAGE_YEARS) {
      const id = partBCellId(row, column);
      const level = levels[column].exact;
      let computed: Num = null;
      // A year before the base has no growth; a blank year or base is a missing year, not a rate.
      if (base !== null && yearOf(column) >= baseYear && level !== null) {
        if (base <= 0) {
          zeroBaseUsed ||= overrideOf(overrides, id) === undefined;
        } else {
          computed = (level * 100) / base - 100;
        }
      }
      const slot = derivedSlot(id, computed, 1, overrides);
      rates[column] = slot.exact;
      rateCells.push(slot.cell);
    }
    if (zeroBaseUsed) {
      issues.push(
        issue(
          '973.partB.zeroBase',
          `${PART_B_ROW_LABELS[row]}: the base year ${baseYear} has ${row === 16 ? 'a headcount' : 'revenue'} of ${base === 0 ? '0' : `${formatNumber(base!)}, which is negative`}, so the growth rates are undefined and left blank.`,
          partBCellId(row, 'avg'),
        ),
      );
    }
    const average = derivedSlot(
      partBCellId(row, 'avg'),
      meanOf(AVERAGE_YEARS.map(column => rates[column])),
      1,
      overrides,
    );
    return { cells: [...rateCells, average.cell], rates, average: average.exact };
  }
  const headcountGrowth = growthRow(16, headcount);
  const revenueGrowth = growthRow(17, revenue);

  // The cells, in row order.
  cells.push(
    ...PART_B_YEAR_COLUMNS.map(column => revenue[column].cell),
    revenueAverage.cell,
    ...(['yMinus4', 'yMinus3', 'yMinus2', 'yMinus1'] as const).map(
      column => rdExpenses[column].cell,
    ),
    rdAverage.cell,
    rdRate.cell,
    ...PART_B_YEAR_COLUMNS.map(column => headcount[column].cell),
    rdEmployees.cell,
    rdEmployeeRate.cell,
    ...headcountGrowth.cells,
    ...revenueGrowth.cells,
  );

  // Missing years: one issue per year naming the cells that are blank.
  for (const column of PART_B_YEAR_COLUMNS) {
    // A year before the enterprise started is not a year the books fail to cover.
    if (!isActive(column)) {
      continue;
    }
    const blank: { name: string; id: string }[] = [];
    if (revenue[column].exact === null) {
      blank.push({ name: 'revenue (row 10)', id: partBCellId(10, column) });
    }
    if (column !== 'year' && rdExpenses[column].exact === null) {
      blank.push({ name: 'R&D expenses (row 11)', id: partBCellId(11, column) });
    }
    if (headcount[column].exact === null) {
      blank.push({ name: 'employees (row 13)', id: partBCellId(13, column) });
    }
    // an unstated R&D flag has its own, more specific issue (`973.partB.rdEmployeesUnstated`)
    if (column === 'year' && rdEmployees.exact === null && input.rdEmployeesBasis !== 'UNSTATED') {
      blank.push({ name: 'R&D employees (row 14)', id: partBCellId(14, 'year') });
    }
    if (blank.length === 0) {
      continue;
    }
    issues.push(
      issue(
        '973.partB.missingYear',
        `Part B has no figure for ${yearNameOf(taxYear, column)}: ${blank.map(found => found.name).join(', ')}. The books or the payroll do not cover it, so the cells are blank, not 0. Override ${blank.map(found => found.id).join(', ')} with the figures if they are known.`,
        blank[0]!.id,
      ),
    );
  }

  // Years whose figures may cover only part of a calendar year: nothing is annualised.
  for (const column of PART_B_YEAR_COLUMNS) {
    const partial = figuresOf(column)?.partial;
    if (!isActive(column) || partial === undefined) {
      continue;
    }
    const reasons = [
      ...(partial.incorporatedOn === undefined
        ? []
        : [`the company was incorporated on ${partial.incorporatedOn}`]),
      ...(partial.salaryMonths === undefined
        ? []
        : [`the salary records cover ${partial.salaryMonths} of 12 months`]),
    ];
    if (reasons.length === 0) {
      continue;
    }
    const isBase = yearOf(column) === baseYear;
    issues.push(
      issue(
        '973.partB.partialYear',
        `The figures of ${yearNameOf(taxYear, column)} may cover only part of the year: ${reasons.join(' and ')}.${isBase ? ' This year is the base of the growth rates (rows 16 and 17), so they may be overstated.' : ''} Nothing was scaled up to a full year; override the cells if the full-year figures are known.`,
        partBCellId(isBase ? 16 : 10, isBase ? 'avg' : column),
      ),
    );
  }

  // Impossible figures.
  if (firstYear !== null && firstYear > taxYear) {
    issues.push(
      issue(
        '973.partB.impossibleValue',
        `The first year of activity (${firstYear}) is after the tax year (${taxYear}).`,
        partBCellId(12, 'avg'),
      ),
    );
  }
  for (const column of PART_B_YEAR_COLUMNS) {
    const value = headcount[column].exact;
    if (value !== null && value < 0) {
      issues.push(
        issue(
          '973.partB.impossibleValue',
          `The headcount of ${yearNameOf(taxYear, column)} is negative (${value}).`,
          partBCellId(13, column),
        ),
      );
    }
  }
  if (rdEmployees.exact !== null && rdEmployees.exact < 0) {
    issues.push(
      issue(
        '973.partB.impossibleValue',
        `The number of R&D employees is negative (${rdEmployees.exact}).`,
        partBCellId(14, 'year'),
      ),
    );
  }
  if (
    rdEmployees.exact !== null &&
    headcount.year.exact !== null &&
    rdEmployees.exact > headcount.year.exact
  ) {
    issues.push(
      issue(
        '973.partB.impossibleValue',
        `There are more R&D employees (${rdEmployees.exact}) than employees in the tax year (${headcount.year.exact}).`,
        partBCellId(14, 'year'),
      ),
    );
  }

  // Row 14: where the figure came from, and whether it can agree with the salary expense.
  const rdEmployeesId = partBCellId(14, 'year');
  const rdEmployeesOverridden = overrideOf(overrides, rdEmployeesId) !== undefined;
  const salaryNote = salaryBasisNote(input.salaryBasis);
  if (input.rdEmployeesBasis === 'ALL_SALARY_IN_RD' && !rdEmployeesOverridden) {
    issues.push(
      issue(
        '973.partB.rdEmployeesDerived',
        `No worker states whether they are an R&D employee, and the whole salary expense is booked under R&D sort codes, so every employee is counted as an R&D employee (${rdEmployees.exact ?? 'unknown'}). ${salaryNote} Set the R&D flag of the workers, or override ${rdEmployeesId}, if some employees are not R&D.`,
        rdEmployeesId,
      ),
    );
  }
  if (
    input.rdEmployeesBasis === 'FLAGGED' &&
    input.rdEmployeesUnflagged !== undefined &&
    input.rdEmployeesUnflagged.workers > 0 &&
    !rdEmployeesOverridden
  ) {
    const { workers, names } = input.rdEmployeesUnflagged;
    issues.push(
      issue(
        '973.partB.rdEmployeesPartlyStated',
        `The R&D flag is stated for some workers but not for ${workers} ${workers === 1 ? 'worker' : 'workers'}${names.length > 0 ? ` (${names.join(', ')})` : ''}, who were counted as not R&D employees. State the flag for them, or override ${rdEmployeesId}.`,
        rdEmployeesId,
      ),
    );
  }
  if (
    input.rdEmployeesBasis === 'UNSTATED' &&
    rdEmployees.exact === null &&
    !rdEmployeesOverridden
  ) {
    issues.push(
      issue(
        '973.partB.rdEmployeesUnstated',
        `The R&D employees (${PART_B_ROW_LABELS[14]}) cannot be told: no worker states whether they are an R&D employee, and the whole salary expense is not booked under R&D sort codes (${input.salaryBasis === 'MIXED' ? 'it is split between R&D and other sort codes' : input.salaryInRd === false ? 'none of it is' : 'the books could not say'}). ${salaryNote} Set the R&D flag of the workers, or override ${rdEmployeesId}.`,
        rdEmployeesId,
      ),
    );
  }
  const salaryInRd = input.salaryInRd ?? null;
  if (salaryInRd !== null && rdEmployees.exact !== null) {
    if (!salaryInRd && rdEmployees.exact > 0) {
      issues.push(
        issue(
          '973.partB.rdSalaryMismatch',
          `There are ${rdEmployees.exact} R&D employees (an R&D employee is one whose entire salary is an R&D expense), but the salary expense is not booked under R&D sort codes. ${salaryNote} Book it under R&D sort codes, or correct the R&D employees.`,
          rdEmployeesId,
        ),
      );
    } else if (
      salaryInRd &&
      headcount.year.exact !== null &&
      rdEmployees.exact < headcount.year.exact - HEADCOUNT_EPSILON
    ) {
      issues.push(
        issue(
          '973.partB.rdSalaryMismatch',
          `The whole salary expense is booked under R&D sort codes, but only ${rdEmployees.exact} of ${headcount.year.exact} employees are R&D employees. ${salaryNote} Either some salary belongs outside R&D, or the other employees are R&D employees too.`,
          rdEmployeesId,
        ),
      );
    }
  }

  const values: Record<PartBRow, Partial<Record<PartBColumn, number | string | null>>> = {
    10: { ...columnsOf(revenue), avg: revenueAverage.exact },
    11: { ...columnsOf(rdExpenses), avg: rdAverage.exact },
    12: { avg: rdRate.exact },
    13: columnsOf(headcount),
    14: { year: rdEmployees.exact },
    15: { year: rdEmployeeRate.exact },
    16: { ...headcountGrowth.rates, avg: headcountGrowth.average },
    17: { ...revenueGrowth.rates, avg: revenueGrowth.average },
  };

  const numberOrNull = (value: number | string | null | undefined): Num =>
    typeof value === 'number' ? value : null;
  const eligibility = evaluateEligibility({
    measures: {
      taxYear,
      firstActivityYear: firstYear,
      rdRate: rdRate.exact,
      rdEmployeeRate: rdEmployeeRate.exact,
      revenue: (['yMinus3', 'yMinus2', 'yMinus1', 'year'] as const).map(
        column => revenue[column].exact,
      ),
      revenueGrowthAverage: numberOrNull(values[17].avg),
      headcount: (['yMinus3', 'yMinus2', 'yMinus1', 'year'] as const).map(
        column => headcount[column].exact,
      ),
      headcountGrowthAverage: numberOrNull(values[16].avg),
    },
    facts: input.facts,
  });
  issues.push(...eligibility.issues);

  return { applicable: true, cells, issues, values, eligibility };
}

function columnsOf(
  slots: Partial<Record<PartBYearColumn, Slot>>,
): Partial<Record<PartBYearColumn, Num>> {
  const result: Partial<Record<PartBYearColumn, Num>> = {};
  for (const column of PART_B_YEAR_COLUMNS) {
    const slot = slots[column];
    if (slot !== undefined) {
      result[column] = slot.exact;
    }
  }
  return result;
}
