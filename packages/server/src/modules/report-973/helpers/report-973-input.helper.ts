import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { getTimelessDateYear } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import type { AdminContext } from '../../admin-context/types.js';
import { isActiveReportOwner } from '../../auth/helpers/report-owner.helper.js';
import { AdminBusinessesProvider } from '../../financial-entities/providers/admin-businesses.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import type { IGetBusinessesByIdsResult } from '../../financial-entities/types.js';
import { withActiveOwnerBooks } from '../../reports/helpers/active-owner-books.helper.js';
import {
  loadAnnualTaxData,
  loadOwnerLedger,
  type OwnerLedger,
} from '../../reports/helpers/annual-tax-data.helper.js';
import {
  loadCompanyIdentity,
  type CompanyIdentity,
} from '../../reports/helpers/company-identity.helper.js';
import {
  isResearchAndDevelopmentSortCode,
  PROFIT_LOSS_OPERATING_EXPENSE_SORT_CODES,
  PROFIT_LOSS_SORT_CODES,
  profitLossByYears,
} from '../../reports/helpers/profit-and-loss.helper.js';
import {
  employerCostTotal,
  monthsWithSalaryRecords,
  salaryMonthYear,
  weightedHeadcount,
  type EmployerCostRecord,
  type HeadcountRecord,
} from '../../salaries/helpers/employer-cost.helper.js';
import { SalariesProvider } from '../../salaries/providers/salaries.provider.js';
import { mapBenefitedIntangibleAssetRow } from '../../tax-incentives/helpers/benefited-intangible-asset-row.helper.js';
import { loadForm901aCompetitiveness } from '../../tax-incentives/helpers/form-901a-sources.helper.js';
import { statutoryTaxRateOf } from '../../tax-incentives/helpers/tax-incentive-rates.js';
import { mapTaxIncentiveRegimeRow } from '../../tax-incentives/helpers/tax-incentive-regime-row.helper.js';
import { taxIncentivesForYear } from '../../tax-incentives/helpers/tax-incentives.helper.js';
import { BenefitedIntangibleAssetsProvider } from '../../tax-incentives/providers/benefited-intangible-assets.provider.js';
import { TaxIncentivesProvider } from '../../tax-incentives/providers/tax-incentives.provider.js';
import type { TaxIncentivesDerivation } from '../../tax-incentives/types.js';
import {
  allowedPartFColumns,
  buildForm973,
  effectiveArea,
  hasPreferredRegime,
  hasTechnologyRegime,
  PART_A_CELLS,
  PART_F_ROWS,
  partEBaselineYears,
  regimeFamilies,
  type BenefitedIntangibleAsset,
  type Form973,
  type Form973Input,
  type Form973Issue,
  type Form973Part,
  type Form973RegimeFamily,
  type Form973Severity,
  type PartBInput,
  type PartBYearFigures,
  type PartDCounterparty,
  type PartDDetailRow,
  type PartDInput,
  type PartDLine,
  type PartECoverage,
  type PartEMeasure,
  type PartERow,
  type PartERowInput,
  type PartFColumn,
  type PartFRow,
  type RuleId,
} from '../domain/index.js';
import { Report973ProfileProvider } from '../providers/report-973-profile.provider.js';
import type {
  Report973EffectivePartDProfile,
  Report973EffectivePartEBaseline,
  Report973PartEBaselineData,
  Report973ProfileProto,
} from '../types.js';
import { mapReport973ProfileRow } from './report-973-profile.helper.js';
import { extractRndLines } from './report-973-rnd-lines.helper.js';

/**
 * The form 973 report of an owner and tax year, in two steps that keep the database out of the
 * logic:
 *
 * 1. `loadReport973Data` reads every source (regimes, company identity, profile, salaries, the
 *    books, the 901א competitiveness) into one plain {@link Report973Data};
 * 2. `buildReport973Input` maps that onto the domain's `Form973Input`, and `assembleReport973`
 *    runs `buildForm973` and adds the issues of the loading step.
 *
 * The two pure functions are unit-tested with synthetic data.
 */

/**
 * A salary record, with the columns headcount and employer cost read, and the worker facts the
 * loader joins from `employees`. The worker facts are null (or absent) when the salary row has no
 * employees record.
 */
export type Report973SalaryRow = HeadcountRecord &
  EmployerCostRecord & {
    employee_id?: string | null;
    employment_type?: string | null;
    controlling_shareholder?: boolean | null;
    /** `employees.rnd_employee`: the worker's R&D flag; null (or absent) when not stated. */
    rnd_employee?: boolean | null;
    /** The salary charge the row is part of (`salaries.charge_id`); null when it has none. */
    charge_id?: string | null;
  };

/** The only worker kind rows 31 and 33 count (`employees.employment_type`). */
const ISRAELI_EMPLOYEE = 'ISRAELI_EMPLOYEE';

/**
 * A row with no employees record (the loader's LEFT JOIN gives `null`) is a legacy row, counted as
 * an Israeli employee and reported. A row without the field at all carries no worker facts and is
 * counted without a report.
 */
function isUnclassified(row: Report973SalaryRow): boolean {
  return row.employment_type === null;
}

function isIsraeliEmployeeRow(row: Report973SalaryRow): boolean {
  return (
    row.employment_type === null ||
    row.employment_type === undefined ||
    row.employment_type === ISRAELI_EMPLOYEE
  );
}

/** Distinct workers of `rows`; rows with no worker id count as one anonymous worker. */
function distinctWorkers(rows: readonly Report973SalaryRow[]): number {
  return new Set(rows.map(row => row.employee_id ?? '')).size;
}

/**
 * What the books give Part B: the P&L revenue and R&D of each year Y-4 to Y, and how the gross
 * salary of the tax year is booked.
 */
export interface Report973PartBBooks {
  /**
   * By calendar year: the P&L revenue and the GAAP R&D expenses (a positive amount), or `null` for
   * a year the books do not cover (see `partBBooksOf`).
   */
  years: Readonly<Record<number, { revenue: number; rdExpenses: number } | null>>;
  /**
   * Whether the gross-salary expense lines of the tax year's salary charges are under R&D sort
   * codes (920 to 925, 930, 931): all of them, none, or some (`PARTIAL`, which cannot be said to be
   * R&D). `source` is `LEDGER` when the lines were read from the charges' ledger records, and
   * `SETTING` when those charges have no ledger and the salary expense category of the admin
   * context stands in (never `PARTIAL`). `null` when neither could say. Reclassification charges
   * outside the salary charges are not seen.
   */
  salary: {
    inRd: 'ALL' | 'NONE' | 'PARTIAL';
    source: 'LEDGER' | 'SETTING';
  } | null;
  /** The names of the workers of the salary rows, by employee id, where the books know them. */
  workerNames: Readonly<Record<string, string>>;
}

/**
 * Part B's books figures. They are read from the owner's ledger on their own, so they do not
 * depend on the active-business tax computation (`Report973BooksOutcome`).
 */
export type Report973PartBBooksOutcome =
  /** The company has no technological regime: nothing was loaded. */
  | { status: 'NOT_NEEDED' }
  | { status: 'LOADED'; books: Report973PartBBooks }
  | { status: 'FAILED'; reason: string };

/** What the books gave: the taxable income of the tax report (workflow step 13), or why not. */
export type Report973BooksOutcome =
  | {
      status: 'LOADED';
      /** `taxAmounts.taxableIncomeAmount`: the taxable income outside sort code 991. */
      taxableIncomeAmount: number;
      /** `taxAmounts.specialTaxableIncome.amount`: the sort code 991 income. */
      specialTaxableIncomeAmount: number;
    }
  /**
   * The owner is not the active business, so the tax computation (which reads session settings)
   * cannot run. A request with no active business fails earlier, in the owner check.
   */
  | { status: 'SKIPPED' }
  | { status: 'FAILED'; reason: string };

/** The 901א competitiveness result field 5 takes ("ישיר"). */
export type Report973CompetitivenessOutcome =
  /** No preferred regime is active: field 5 is not asked, so nothing was loaded. */
  | { status: 'NOT_NEEDED' }
  /** `met` is the 901א answer: `null` when it cannot be determined. */
  | { status: 'LOADED'; met: boolean | null }
  | { status: 'FAILED'; reason: string };

/** Everything the report reads, before any mapping. */
export interface Report973Data {
  year: number;
  /** What the owner's regimes say about `year`, derived once per request (`taxIncentivesForYear`). */
  incentives: TaxIncentivesDerivation;
  identity: CompanyIdentity;
  profile: Report973ProfileProto;
  /** The Part E baseline in force: the latest profile baseline up to `year`. */
  effectivePartEBaseline: Report973EffectivePartEBaseline | null;
  /**
   * The owner's salary records of the two baseline years and the tax year, and, for a technological
   * enterprise, of Y-4 to Y (Part B).
   */
  salaryRows: readonly Report973SalaryRow[];
  /** `businesses_admin.vc_investment_year` (field 4); `null` when none is recorded. */
  vcInvestmentYear: number | null;
  books: Report973BooksOutcome;
  /** The books' figures of Part B (revenue, R&D, how the salary is booked). */
  partBBooks: Report973PartBBooksOutcome;
  competitiveness: Report973CompetitivenessOutcome;
  /**
   * The owner's benefited intangible assets (Part C), whatever their years. Empty when
   * {@link assetsLoad} says the load failed.
   */
  assets: readonly BenefitedIntangibleAsset[];
  /** Whether `assets` could be read; absent means loaded. */
  assetsLoad?: Report973AssetsOutcome;
  /**
   * The R&D lines of the books for Part D; absent means not loaded (the part is then not
   * computed, as when the books are skipped).
   */
  partD?: Report973PartDLoad;
  /**
   * The Part D profile in force (cumulative over the years up to `year`); absent = the profile of
   * the tax year alone.
   */
  partDProfile?: Report973EffectivePartDProfile;
}

/**
 * What loading the R&D lines of the books (Part D) gave. `NOT_NEEDED`: no technological regime is
 * active. `FAILED`: the lines, the counterparties or the cumulative profile could not be read.
 */
export type Report973PartDLoad =
  | { status: 'NOT_NEEDED' }
  | { status: 'FAILED'; reason: string }
  | {
      status: 'LOADED';
      lines: readonly PartDLine[];
      counterparties: readonly PartDCounterparty[];
      /**
       * The GAAP R&D by calendar year, from the first year of any asset through the tax year, as the
       * profit and loss report's R&D line gives it.
       */
      gaapRndByYear: Readonly<Record<number, number>>;
      /** The admin context's foreign-development tax category, `null` when not set. */
      foreignDevelopmentTaxCategoryId: string | null;
    };

/** What loading the benefited intangible assets gave. */
export type Report973AssetsOutcome = { status: 'LOADED' } | { status: 'FAILED'; reason: string };

// ---------------------------------------------------------------------------------------------
// Issues of the loading step
// ---------------------------------------------------------------------------------------------

/**
 * The rules the loading step raises, next to the domain's `RULES` (which are about the form's
 * contents). They describe a source that could not be read, so they are not part of the domain
 * registry; they are listed in docs/form-973/knowledge.md under the rule table.
 */
export const REPORT_973_LOAD_RULES = {
  '973.books.skipped': {
    severity: 'WARNING',
    part: 'F',
    description:
      'The books were not read because the owner is not the active business: the tax computation reads session settings, so Part F has no default and the reconciliation is skipped.',
  },
  '973.books.failed': {
    severity: 'WARNING',
    part: 'F',
    description:
      'The tax computation of the year failed: Part F has no default and the reconciliation is skipped.',
  },
  '973.partB.booksFailed': {
    severity: 'WARNING',
    part: 'B',
    description:
      "Part B's revenue and R&D could not be read from the owner's ledger: rows 10 and 11 are blank (not 0) and the salary statement for row 14 is unknown.",
  },
  '973.competitiveness.unavailable': {
    severity: 'INFO',
    part: 'A',
    description:
      'The form 901א competitiveness test could not be computed: field 5 ("ישיר") is left to the profile.',
  },
  '973.partD.unavailable': {
    severity: 'WARNING',
    part: 'D',
    description:
      'The R&D lines of the books, their counterparties or the Part D profile could not be read: Part D is not computed and has no nexus ratio.',
  },
  '973.assets.unavailable': {
    severity: 'WARNING',
    part: 'C',
    description:
      'The benefited intangible assets could not be read: Part C lists none and Part D has no asset to measure, so the part is incomplete until they load.',
  },
} as const satisfies Record<
  string,
  { severity: Form973Severity; part: Form973Part; description: string }
>;

export type Report973LoadRuleId = keyof typeof REPORT_973_LOAD_RULES;

/** A finding of the report: a domain issue, or one of {@link REPORT_973_LOAD_RULES}. */
export interface Report973Issue {
  ruleId: RuleId | Report973LoadRuleId;
  severity: Form973Severity;
  message: string;
  path?: string;
  part?: Form973Part;
}

function loadIssue(ruleId: Report973LoadRuleId, message: string): Report973Issue {
  const { severity, part } = REPORT_973_LOAD_RULES[ruleId];
  return { ruleId, severity, message, part };
}

const SEVERITY_ORDER: Record<Form973Severity, number> = { ERROR: 0, WARNING: 1, INFO: 2 };

/** Errors first, then warnings, then information; each group keeps its order. */
export function sortReport973Issues<T extends { severity: Form973Severity }>(
  issues: readonly T[],
): T[] {
  return issues
    .map((found, index) => ({ found, index }))
    .toSorted(
      (a, b) =>
        SEVERITY_ORDER[a.found.severity] - SEVERITY_ORDER[b.found.severity] || a.index - b.index,
    )
    .map(({ found }) => found);
}

function booksIssues(books: Report973BooksOutcome): Report973Issue[] {
  switch (books.status) {
    case 'LOADED':
      return [];
    case 'SKIPPED':
      return [
        loadIssue(
          '973.books.skipped',
          'Part F was not computed from the books: the company is not the active business. Switch to it to compute them, or fill Part F with overrides.',
        ),
      ];
    case 'FAILED':
      return [
        loadIssue(
          '973.books.failed',
          `Part F could not be computed from the books (${books.reason}): fill it with overrides.`,
        ),
      ];
  }
}

function partBBooksIssues(outcome: Report973PartBBooksOutcome): Report973Issue[] {
  return outcome.status === 'FAILED'
    ? [
        loadIssue(
          '973.partB.booksFailed',
          `Part B could not be computed from the books (${outcome.reason}): rows 10 and 11 are blank, not 0, and it is not known how the salary is booked. Fill them with overrides.`,
        ),
      ]
    : [];
}

function competitivenessIssues(outcome: Report973CompetitivenessOutcome): Report973Issue[] {
  return outcome.status === 'FAILED'
    ? [
        loadIssue(
          '973.competitiveness.unavailable',
          `The form 901א competitiveness test could not be computed (${outcome.reason}).`,
        ),
      ]
    : [];
}

function partDIssues(outcome: Report973PartDLoad | undefined): Report973Issue[] {
  return outcome?.status === 'FAILED'
    ? [
        loadIssue(
          '973.partD.unavailable',
          `The R&D of the books or the Part D profile could not be read (${outcome.reason}): Part D is not computed. Fill it with overrides.`,
        ),
      ]
    : [];
}

function assetsIssues(outcome: Report973AssetsOutcome | undefined): Report973Issue[] {
  return outcome?.status === 'FAILED'
    ? [
        loadIssue(
          '973.assets.unavailable',
          `The benefited intangible assets could not be read (${outcome.reason}): Part C and Part D are incomplete.`,
        ),
      ]
    : [];
}

// ---------------------------------------------------------------------------------------------
// Mapping
// ---------------------------------------------------------------------------------------------

/**
 * Field 4 (venture capital): the year of the investment recorded on the admin business
 * (`businesses_admin.vc_investment_year`), for the tax years from that year on: the investment is
 * cumulative and counts from the year it was made, so a tax year before it is "לא". A cell
 * override of `A.f4.year` takes precedence when one is defined (then the "כן" box follows it).
 * `null` is "לא".
 */
function vcInvestmentYearOf(
  profile: Report973ProfileProto,
  recordedYear: number | null,
  taxYear: number,
): number | null {
  const override = profile.cellOverrides.find(found => found.cellId === PART_A_CELLS.vcYear);
  if (typeof override?.value === 'number' && Number.isFinite(override.value)) {
    return override.value;
  }
  return recordedYear !== null && recordedYear <= taxYear ? recordedYear : null;
}

/**
 * The statutory rates (percent) Part F places row 36 by, from the active preferred regime: one
 * `statutoryTaxRateOf` call per area. A special preferred regime wins over a plain one when both
 * are active (the lower rate is the special regime's). No active preferred regime: no rate.
 */
function statutoryRatesOf(
  incentives: TaxIncentivesDerivation,
  year: number,
): { areaA: number | null; other: number | null } {
  const active = incentives.activeRegimes.map(regime => regime.regime);
  const regime = active.includes('SPECIAL_PREFERRED_ENTERPRISE')
    ? 'SPECIAL_PREFERRED_ENTERPRISE'
    : active.includes('PREFERRED_ENTERPRISE')
      ? 'PREFERRED_ENTERPRISE'
      : null;
  if (regime === null) {
    return { areaA: null, other: null };
  }
  return {
    areaA: statutoryTaxRateOf(regime, 'AREA_A', year),
    other: statutoryTaxRateOf(regime, 'OTHER', year),
  };
}

/**
 * The statutory rates of the active technological regime for row 35, one `statutoryTaxRateOf` call
 * per area. A special regime (SPTE) wins over a plain one (PTE) when both are active. No active
 * technological regime: no rate.
 */
function technologyRatesOf(
  incentives: TaxIncentivesDerivation,
  year: number,
): { areaA: number | null; other: number | null } {
  const active = incentives.activeRegimes.map(regime => regime.regime);
  const regime = active.includes('SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE')
    ? 'SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE'
    : active.includes('PREFERRED_TECHNOLOGY_ENTERPRISE')
      ? 'PREFERRED_TECHNOLOGY_ENTERPRISE'
      : null;
  if (regime === null) {
    return { areaA: null, other: null };
  }
  return {
    areaA: statutoryTaxRateOf(regime, 'AREA_A', year),
    other: statutoryTaxRateOf(regime, 'OTHER', year),
  };
}

type PartEMeasures = Record<PartERow, PartERowInput>;

/** A value a person typed into the profile (INPUT), or nothing when it is not set. */
function typed(value: number | undefined): PartEMeasure {
  return value === undefined ? null : { value, source: 'INPUT' };
}

/**
 * The four Part E rows:
 *
 * - Israel rows (31, 33) come from the salaries of Israeli employees (`employment_type`
 *   `ISRAELI_EMPLOYEE`, or no employees record: a legacy row): the weighted headcount and the employer cost of
 *   the two baseline years and of the tax year. A year with no salary records is `null` (the books
 *   do not cover it). The profile's baseline (INPUT) takes precedence over the two book years when
 *   it has a value for the row.
 * - Group rows (32, 34) have no books: the baseline is the profile's, the tax year is the profile's
 *   `group_figures`.
 */
function partERows(
  year: number,
  firstBenefitYear: number | null,
  allRows: readonly Report973SalaryRow[],
  baseline: Report973PartEBaselineData,
  groupFigures: Report973ProfileProto['groupFigures'],
): PartEMeasures {
  const [year1, year2] =
    firstBenefitYear === null ? [null, null] : partEBaselineYears(firstBenefitYear);
  const rows = allRows.filter(isIsraeliEmployeeRow);
  const books = (measure: typeof weightedHeadcount | typeof employerCostTotal) => ({
    baselineYear1: year1 === null ? null : measure(rows, year1),
    baselineYear2: year2 === null ? null : measure(rows, year2),
    taxYear: measure(rows, year),
  });
  const withBaseline = (input: PartERowInput, value: number | undefined): PartERowInput =>
    value === undefined ? input : { ...input, baseline: typed(value) };
  const group = (baselineValue: number | undefined, yearValue: number | undefined) =>
    withBaseline(
      { baselineYear1: null, baselineYear2: null, taxYear: typed(yearValue) },
      baselineValue,
    );
  return {
    31: withBaseline(books(weightedHeadcount), baseline.israelEmployees),
    32: group(baseline.groupEmployees, groupFigures.groupEmployees),
    33: withBaseline(books(employerCostTotal), baseline.israelSalaries),
    34: group(baseline.groupSalaries, groupFigures.groupSalaries),
  };
}

/**
 * How many months of each Part E year slot the salary records cover, for the domain's
 * `973.partE.partialYear` warning. It is counted from the same rows as the Part E figures
 * (`partERows`), so the warning describes the records the figures came from.
 *
 * - Months are counted over Israeli employees only, like the figures; the rows of other worker
 *   kinds are reported as `excluded`, and the controlling shareholders among the counted rows as
 *   `controllingShareholders`. A row with no employees record counts as an Israeli employee and is
 *   reported as `unclassifiedWorkers`.
 * - The two baseline slots are left out when there is no baseline year pair (no first benefit
 *   year), like their figures.
 * - No salary records at all gives no coverage rather than zeros: nothing was read, so nothing is
 *   claimed. (A single year without records is not claimed either: the domain only warns for 1 to
 *   11 months.)
 */
function partECoverage(
  year: number,
  firstBenefitYear: number | null,
  allRows: readonly Report973SalaryRow[],
): PartECoverage | undefined {
  if (allRows.length === 0) {
    return undefined;
  }
  const rows = allRows.filter(isIsraeliEmployeeRow);
  const slot = (slotYear: number) => {
    const yearRows = (list: readonly Report973SalaryRow[]) =>
      list.filter(row => salaryMonthYear(row.month) === slotYear);
    const excludedRows = yearRows(allRows.filter(row => !isIsraeliEmployeeRow(row)));
    const countedRows = yearRows(rows);
    const unclassified = countedRows.filter(isUnclassified);
    const shareholders = countedRows.filter(row => row.controlling_shareholder === true);
    return {
      year: slotYear,
      monthsCovered: monthsWithSalaryRecords(rows, slotYear),
      ...(excludedRows.length === 0 && unclassified.length === 0
        ? {}
        : {
            excluded: {
              rows: excludedRows.length,
              workers: distinctWorkers(excludedRows),
              ...(unclassified.length === 0
                ? {}
                : { unclassifiedWorkers: distinctWorkers(unclassified) }),
            },
          }),
      ...(shareholders.length === 0
        ? {}
        : { controllingShareholders: distinctWorkers(shareholders) }),
    };
  };
  const baselineYears = firstBenefitYear === null ? null : partEBaselineYears(firstBenefitYear);
  return {
    ...(baselineYears === null
      ? {}
      : { baselineYear1: slot(baselineYears[0]), baselineYear2: slot(baselineYears[1]) }),
    taxYear: slot(year),
  };
}

/** The calendar years of Part B: Y-4 to Y, oldest first. */
function partBYears(year: number): number[] {
  return [year - 4, year - 3, year - 2, year - 1, year];
}

/**
 * Part B (technological enterprises only; `null` for any other company):
 *
 * - **Revenue and R&D** (rows 10 and 11) of Y-4 to Y are the P&L's, from the books
 *   (`Report973PartBBooks`). A year the books do not cover, or any year when they could not be
 *   read, is `null`: blank cells and a missing-year warning, never 0.
 * - **Headcount** (row 13) of Y-4 to Y is the weighted headcount (`weightedHeadcount`) of the same
 *   salary rows as Part E row 31: Israeli employees, plus rows with no employees record (so, in
 *   Part B's years, legacy rows count as Israeli employees; `973.partE.workersExcluded` only
 *   reports Part E's slots). A year without salary records is `null`.
 * - **R&D employees** (row 14) of the tax year are the weighted headcount of the Israeli-employee
 *   rows of the workers whose `rnd_employee` flag is true. When no worker of the year states the
 *   flag at all, and the whole gross salary of the year's salary charges is booked under R&D sort
 *   codes, every employee counts as an R&D employee (basis `ALL_SALARY_IN_RD`); otherwise the figure
 *   cannot be told (`null`, basis `UNSTATED`). A worker who has not stated the flag next to others
 *   who have counts as not R&D, and is reported (`rdEmployeesUnflagged`). Without salary records
 *   for the tax year there is no headcount to take a share of, so the cell is blank and Part B
 *   reports the missing year.
 * - **Salary in R&D**: `true` when all of the gross-salary lines are under R&D sort codes, `false`
 *   when none is; `null` when they are split (`salaryBasis` `MIXED`) or the books could not say.
 * - **Partial years**: a year in which the company was incorporated after 1 January, or whose
 *   salary records cover fewer than 12 months, is marked (`partial`) so the domain can say that
 *   its figures may cover only part of the year. Nothing is scaled.
 * - **First year of activity**: the incorporation year of the company identity, `null` when it is
 *   not set. (The first ledger year would be a worse guess: books often start after the company.)
 */
export function buildPartBInput(
  data: Report973Data,
  regimes: readonly Form973RegimeFamily[],
): Form973Input['partB'] {
  if (!hasTechnologyRegime(regimes)) {
    return null;
  }
  const { year } = data;
  const rows = data.salaryRows.filter(isIsraeliEmployeeRow);
  const books = data.partBBooks.status === 'LOADED' ? data.partBBooks.books : undefined;
  const incorporationDate = data.identity.incorporationDate;

  const firstActivityYear =
    incorporationDate === undefined ? null : getTimelessDateYear(incorporationDate);
  const firstSalaryYear =
    partBYears(year).find(found => weightedHeadcount(rows, found) !== null) ?? null;

  const years: Record<number, PartBYearFigures> = {};
  for (const partBYear of partBYears(year)) {
    const figures = books?.years[partBYear] ?? null;
    const headcount = weightedHeadcount(rows, partBYear);
    const incorporatedMidYear =
      incorporationDate !== undefined &&
      getTimelessDateYear(incorporationDate) === partBYear &&
      !incorporationDate.endsWith('-01-01');
    // fewer than 12 salary months only says "part of a year" for the year the payroll starts in (or
    // a year up to the first activity year): a year-round company that hired in March is not partial
    const payrollStartYear =
      partBYear === firstSalaryYear ||
      (firstActivityYear !== null && partBYear <= firstActivityYear);
    const salaryMonths =
      headcount === null || !payrollStartYear ? 12 : monthsWithSalaryRecords(rows, partBYear);
    const partial = {
      ...(incorporatedMidYear ? { incorporatedOn: incorporationDate } : {}),
      ...(salaryMonths < 12 ? { salaryMonths } : {}),
    };
    years[partBYear] = {
      revenue: figures?.revenue ?? null,
      rdExpenses: figures?.rdExpenses ?? null,
      headcount,
      ...(Object.keys(partial).length === 0 ? {} : { partial }),
    };
  }

  let salaryInRd: boolean | null = null;
  let salaryBasis: PartBInput['salaryBasis'];
  if (books?.salary) {
    if (books.salary.inRd === 'PARTIAL') {
      salaryBasis = 'MIXED';
    } else {
      salaryInRd = books.salary.inRd === 'ALL';
      salaryBasis = books.salary.source;
    }
  }
  let rdEmployees: number | null = null;
  let rdEmployeesBasis: PartBInput['rdEmployeesBasis'];
  let rdEmployeesUnflagged: PartBInput['rdEmployeesUnflagged'];
  const headcount = years[year]?.headcount ?? null;
  if (headcount !== null) {
    const yearRows = rows.filter(row => salaryMonthYear(row.month) === year);
    if (yearRows.some(row => row.rnd_employee === true || row.rnd_employee === false)) {
      const flagged = yearRows.filter(row => row.rnd_employee === true);
      rdEmployees = flagged.length === 0 ? 0 : weightedHeadcount(flagged, year);
      rdEmployeesBasis = 'FLAGGED';
      // only the rows that add to the headcount: a settlement-only row is no employed month
      const counted = yearRows.filter(row => (weightedHeadcount([row], year) ?? 0) > 0);
      const stated = new Set(
        counted.filter(row => row.rnd_employee != null).map(row => row.employee_id ?? ''),
      );
      const unflagged = new Set(
        counted
          .filter(row => row.rnd_employee == null)
          .map(row => row.employee_id ?? '')
          .filter(id => !stated.has(id)),
      );
      if (unflagged.size > 0) {
        rdEmployeesUnflagged = {
          workers: unflagged.size,
          names: [...unflagged]
            .map(id => books?.workerNames[id])
            .filter((name): name is string => name !== undefined && name !== '')
            .toSorted(),
        };
      }
    } else if (salaryInRd === true) {
      rdEmployees = headcount;
      rdEmployeesBasis = 'ALL_SALARY_IN_RD';
    } else {
      rdEmployeesBasis = 'UNSTATED';
    }
  }

  return {
    years,
    rdEmployees,
    ...(rdEmployeesBasis === undefined ? {} : { rdEmployeesBasis }),
    ...(rdEmployeesUnflagged === undefined ? {} : { rdEmployeesUnflagged }),
    salaryInRd,
    ...(salaryBasis === undefined ? {} : { salaryBasis }),
    firstActivityYear,
  };
}

/**
 * Maps the loaded data onto the domain input of `buildForm973`.
 *
 * - **Regimes and area** (fields 2, 3, 6; Part E baseline years): from `taxIncentivesForYear`.
 * - **Part A identity**: `loadCompanyIdentity` (the same company details as 1214 and 901א).
 * - **Field 4** (venture capital): see `vcInvestmentYearOf`.
 * - **Part B** (technological enterprises only): see `buildPartBInput`.
 * - **Field 5**: the 901א result and the profile's answers are passed as they are; the domain
 *   applies the precedence and raises the issues. Field 6's group revenue and field 7 are the
 *   profile's.
 * - **Part E**: see `partERows`; the months of each year the salary records cover, for the
 *   partial-year warning, see `partECoverage`.
 * - **Part F**: the books' `taxableIncomeAmount` and the sort code 991 income. Without the books
 *   (skipped or failed) both are `null`: the domain places no default and does not reconcile, and
 *   the loading issue says why. The technological rates (`technologyRatesOf`) and the year's own
 *   production and marketing attributions (no inheritance from earlier years) come with them.
 * - **Part C**: the owner's benefited intangible assets, all of them: the domain picks the ones
 *   active in the tax year.
 * - **Part D**: the R&D lines, counterparties and GAAP R&D that `loadReport973Data` read, with the
 *   profile's settings, row 21 acquisitions and classification overrides (`partDInputOf`).
 * - **Declaration and overrides**: the profile's.
 */
export function buildReport973Input(data: Report973Data): Form973Input {
  const { year, identity, profile } = data;
  const { incentives } = data;
  const regimes = regimeFamilies(incentives.activeRegimes.map(regime => regime.regime));
  const baseline = data.effectivePartEBaseline?.values ?? {};
  // without books (skipped or failed) the domain gets `null`: no default, no reconciliation
  const books = data.books.status === 'LOADED' ? data.books : null;
  const coverage = partECoverage(year, incentives.firstBenefitYear, data.salaryRows);
  const coverageEntry = coverage === undefined ? {} : { partECoverage: coverage };

  return {
    taxYear: year,
    regimes,
    area: { area: incentives.developmentArea, areaAShare: incentives.areaAShare },
    partB: buildPartBInput(data, regimes),
    partA: {
      identity: {
        companyName: identity.companyName ?? null,
        fileNumber: identity.fileNumber ?? null,
        address: identity.address ?? null,
        assessingOffice: identity.assessingOffice ?? null,
        incorporationDate: identity.incorporationDate ?? null,
      },
      approval: {
        status: incentives.approval?.status ?? null,
        authority: incentives.approval?.authority ?? null,
      },
      vcInvestmentYear: vcInvestmentYearOf(profile, data.vcInvestmentYear, year),
      competitive: {
        direct901a: data.competitiveness.status === 'LOADED' ? data.competitiveness.met : null,
        directOverride: profile.competitiveEnterprise.directOverride ?? null,
        indirect: profile.competitiveEnterprise.indirect ?? null,
      },
      groupRevenueBillions: profile.groupFigures.groupRevenueBillions ?? null,
      regulation10Applied: profile.regulation10.applied ?? null,
    },
    partE: partERows(
      year,
      incentives.firstBenefitYear,
      data.salaryRows,
      baseline,
      profile.groupFigures,
    ),
    ...coverageEntry,
    partF: {
      taxableIncomeAmount: books?.taxableIncomeAmount ?? null,
      specialTaxableIncomeAmount: books?.specialTaxableIncomeAmount ?? null,
      statutoryRates: statutoryRatesOf(incentives, year),
      technologyRates: technologyRatesOf(incentives, year),
      // this year's profile only: an annual amount is not inherited from an earlier year
      productionAttribution: profile.partFInputs.productionAttribution ?? null,
      marketingAttribution: profile.partFInputs.marketingAttribution ?? null,
    },
    partC: { assets: data.assets },
    partD: partDInputOf(data),
    declaration: {
      signerName: profile.declaration.signerName ?? null,
      signerRole: profile.declaration.signerRole ?? null,
      signedOn: profile.declaration.signedOn ?? null,
    },
    overrides: Object.fromEntries(
      profile.cellOverrides.map(override => [override.cellId, override.value]),
    ),
  };
}

/**
 * Part D's input: the loaded R&D lines (`null` lines when they could not be read, which the part
 * reports) with the profile's settings, acquisitions and classification overrides. Those are the
 * cumulative profile of `loadReport973Data` (`partDProfile`), or the tax year's own profile when
 * it was not loaded. An acquisition without a whole year and an override with a row outside 20 to
 * 24 (the API refuses both) are left out.
 */
function partDInputOf(data: Report973Data): Form973Input['partD'] {
  const partDInputs = (data.partDProfile ?? data.profile).partDInputs;
  const rndClassificationOverrides =
    data.partDProfile?.rndClassificationOverrides ??
    data.profile.rndClassificationOverrides.map(entry => ({ ...entry, year: data.year }));
  const loaded = data.partD?.status === 'LOADED' ? data.partD : null;
  const acquisitions = Array.isArray(partDInputs.knowledgeAcquisitions)
    ? partDInputs.knowledgeAcquisitions.filter(entry => Number.isInteger(entry.year))
    : [];
  return {
    lines: loaded?.lines ?? null,
    counterparties: loaded?.counterparties ?? [],
    ...(loaded
      ? {
          gaapRndByYear: loaded.gaapRndByYear,
          foreignDevelopmentTaxCategoryId: loaded.foreignDevelopmentTaxCategoryId,
        }
      : {}),
    ...(partDInputs.unrelatedAbroadQualifying === undefined
      ? {}
      : { unrelatedAbroadQualifying: partDInputs.unrelatedAbroadQualifying }),
    knowledgeAcquisitions: acquisitions,
    toolsInIsraelTaxCategoryIds: Array.isArray(partDInputs.toolsInIsraelTaxCategoryIds)
      ? partDInputs.toolsInIsraelTaxCategoryIds
      : [],
    classificationOverrides: rndClassificationOverrides
      .filter(entry => entry.row === undefined || (entry.row >= 20 && entry.row <= 24))
      .map(entry => ({
        chargeId: entry.chargeId,
        taxCategoryId: entry.taxCategoryId,
        row: (entry.row ?? null) as PartDDetailRow | null,
        location: entry.location ?? null,
        qualifying: entry.qualifying ?? null,
        year: entry.year,
      })),
  } satisfies Omit<PartDInput, 'taxYear' | 'regimes' | 'assets' | 'overrides'>;
}

/** The built form, with the facts the GraphQL layer needs next to it. */
export interface Report973Result {
  /** Whether the regimes of the year require form 973. The form is built either way. */
  required: boolean;
  /** The codes of the active form 973 regimes (PFE, SPFE, PTE, SPTE). */
  regimeCodes: string[];
  form: Form973;
  books: Report973BooksOutcome['status'];
  /**
   * The Part F reconciliation, or `null` when there is nothing to compare: no layout for the year,
   * or the books were not read.
   */
  reconciliation: Form973['reconciliation'];
  /**
   * The columns each Part F row may use for this company, from its regimes and place of activity
   * (field 2 after overrides): the domain's `allowedPartFColumns`. A row the company does not file
   * has none. The other cells of the grid are crossed out on the form.
   */
  allowedColumns: Record<PartFRow, PartFColumn[]>;
  /** The year of the profile the Part E baseline in force came from; `null` when there is none. */
  effectiveBaselineSourceYear: number | null;
  /** Every issue, errors first: the loading step's, then the form's. */
  issues: Report973Issue[];
}

/** Builds the form from loaded data and adds the issues of the loading step. */
export function assembleReport973(data: Report973Data): Report973Result {
  const { incentives } = data;
  const input = buildReport973Input(data);
  const form = buildForm973(input);
  const formIssues: Form973Issue[] = form.issues;
  const area = effectiveArea(input.area, form.parts.A);
  return {
    required: incentives.requiresForm973,
    regimeCodes: regimeFamilies(incentives.activeRegimes.map(regime => regime.regime)).map(
      family => family.code,
    ),
    form,
    books: data.books.status,
    reconciliation: form.reconciliation,
    allowedColumns: Object.fromEntries(
      PART_F_ROWS.map(row => [row, allowedPartFColumns(row, input.regimes, area)]),
    ) as Record<PartFRow, PartFColumn[]>,
    effectiveBaselineSourceYear: data.effectivePartEBaseline?.sourceYear ?? null,
    issues: sortReport973Issues([
      ...booksIssues(data.books),
      ...partBBooksIssues(data.partBBooks),
      ...competitivenessIssues(data.competitiveness),
      ...assetsIssues(data.assetsLoad),
      ...partDIssues(data.partD),
      // with the assets unread, "no asset is active" would be a false claim
      ...(data.assetsLoad?.status === 'FAILED'
        ? formIssues.filter(
            found =>
              found.ruleId !== '973.partC.noAsset' && found.ruleId !== '973.partD.notComputed',
          )
        : formIssues),
    ]),
  };
}

// ---------------------------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------------------------

/** What `partBBooksOf` reads besides the ledger. */
export interface PartBBooksOptions {
  /**
   * `initialAccounterYear` of the owner's admin context: the first year the books are complete.
   * `null` when it is not set.
   */
  initialAccounterYear: number | null;
  /** The salary categories of the owner's admin context; `null` when it could not be read. */
  salaries: Pick<
    AdminContext['salaries'],
    | 'salaryExpensesTaxCategoryId'
    | 'zkufotExpensesTaxCategoryId'
    | 'socialSecurityExpensesTaxCategoryId'
    | 'trainingFundExpensesTaxCategoryId'
    | 'pensionExpensesTaxCategoryId'
    | 'compensationFundExpensesTaxCategoryId'
    | 'recoveryReserveExpensesTaxCategoryId'
  > | null;
  /**
   * The general tax categories of the owner's admin context whose debits in a salary charge are not
   * salary (exchange-rate and fee lines); `null` when it could not be read.
   */
  generalTaxCategories: Pick<
    AdminContext['general']['taxCategories'],
    'exchangeRateTaxCategoryId' | 'feeTaxCategoryId' | 'generalFeeTaxCategoryId'
  > | null;
  /** The salary rows loaded for the report (their `charge_id` and `employee_id` are read). */
  salaryRows: readonly Report973SalaryRow[];
}

type PartBLedger = Pick<OwnerLedger, 'ledgerRecords' | 'ledgerByYear' | 'financialEntitiesById'> &
  // absent reads every year with the current classification
  Partial<Pick<OwnerLedger, 'classificationTimeline'>>;

/** The entities as they were classified in a tax year. */
const entitiesOfYear = (
  ledger: Pick<PartBLedger, 'financialEntitiesById' | 'classificationTimeline'>,
  year: number,
) =>
  ledger.classificationTimeline?.entitiesByIdAt(ledger.financialEntitiesById, year) ??
  ledger.financialEntitiesById;

/** The first year with a ledger record that touches an entity with a profit-and-loss sort code. */
function firstProfitLossYear(ledger: PartBLedger): number | null {
  let first: number | null = null;
  for (const [recordYear, records] of ledger.ledgerByYear) {
    if (first !== null && recordYear >= first) {
      continue;
    }
    const entities = entitiesOfYear(ledger, recordYear);
    const isProfitLoss = (entityId: string | null) =>
      entityId !== null && PROFIT_LOSS_SORT_CODES.includes(entities.get(entityId)?.sort_code ?? -1);
    if (
      records.some(
        record =>
          isProfitLoss(record.credit_entity1) ||
          isProfitLoss(record.credit_entity2) ||
          isProfitLoss(record.debit_entity1) ||
          isProfitLoss(record.debit_entity2),
      )
    ) {
      first = recordYear;
    }
  }
  return first;
}

/**
 * How the gross salary of `year` is booked: the ledger records of the year's salary charges (the
 * rows' `charge_id`) also hold the payments (debits of the workers and funds), fees, exchange-rate
 * lines and balance cancellations, so only a debit line to a **tax category** with an operating
 * expense sort code counts, and not the other salary categories (employer contributions, zkufot,
 * reserves) nor the exchange-rate and fee categories. Each such line is under an R&D sort code or
 * not. A negative line (a correction) counts as a line of its category. When the charges have no
 * such lines, the salary expense category of the settings stands in (source `SETTING`); `null` when
 * that is not set or has no sort code either, and `null` whenever the admin context could not be
 * read (the other categories cannot be told apart). Reclassification charges outside the salary
 * charges are not seen.
 */
function salaryBookingOf(
  ledger: PartBLedger,
  year: number,
  options: PartBBooksOptions,
): Report973PartBBooks['salary'] {
  const { salaries, generalTaxCategories } = options;
  if (salaries === null || generalTaxCategories === null) {
    return null;
  }
  const yearEntities = entitiesOfYear(ledger, year);
  const sortCodeOf = (entityId: string) => yearEntities.get(entityId)?.sort_code;
  const chargeIds = new Set(
    options.salaryRows
      .filter(row => salaryMonthYear(row.month) === year && row.charge_id)
      .map(row => row.charge_id as string),
  );
  const otherCategories = new Set(
    [
      salaries.zkufotExpensesTaxCategoryId,
      salaries.socialSecurityExpensesTaxCategoryId,
      salaries.trainingFundExpensesTaxCategoryId,
      salaries.pensionExpensesTaxCategoryId,
      salaries.compensationFundExpensesTaxCategoryId,
      salaries.recoveryReserveExpensesTaxCategoryId,
      generalTaxCategories.exchangeRateTaxCategoryId,
      generalTaxCategories.feeTaxCategoryId,
      generalTaxCategories.generalFeeTaxCategoryId,
    ].filter((id): id is string => id != null),
  );
  const isGrossSalaryLine = (
    entityId: string | null,
    amount: string | null,
  ): entityId is string => {
    if (!entityId || Number(amount ?? 0) === 0 || otherCategories.has(entityId)) {
      return false;
    }
    const entity = yearEntities.get(entityId);
    return (
      entity?.type === 'tax_category' &&
      entity.sort_code != null &&
      PROFIT_LOSS_OPERATING_EXPENSE_SORT_CODES.includes(entity.sort_code)
    );
  };
  const lines: boolean[] = [];
  if (chargeIds.size > 0) {
    for (const record of ledger.ledgerRecords) {
      if (!chargeIds.has(record.charge_id)) {
        continue;
      }
      if (isGrossSalaryLine(record.debit_entity1, record.debit_local_amount1)) {
        lines.push(isResearchAndDevelopmentSortCode(sortCodeOf(record.debit_entity1!)));
      }
      if (isGrossSalaryLine(record.debit_entity2, record.debit_local_amount2)) {
        lines.push(isResearchAndDevelopmentSortCode(sortCodeOf(record.debit_entity2!)));
      }
    }
  }
  if (lines.length > 0) {
    const inRd = lines.filter(Boolean).length;
    return {
      inRd: inRd === lines.length ? 'ALL' : inRd === 0 ? 'NONE' : 'PARTIAL',
      source: 'LEDGER',
    };
  }
  const settingId = salaries.salaryExpensesTaxCategoryId;
  const settingSortCode = settingId ? sortCodeOf(settingId) : undefined;
  return settingSortCode == null
    ? null
    : {
        inRd: isResearchAndDevelopmentSortCode(settingSortCode) ? 'ALL' : 'NONE',
        source: 'SETTING',
      };
}

/**
 * The books' figures of Part B from the owner's ledger: revenue and GAAP R&D (positive) of Y-4 to Y
 * by `profitLossByYears`, and how the tax year's gross salary is booked (`salaryBookingOf`).
 *
 * **Coverage**: the books cover every year from the owner's `initialAccounterYear` on (the first
 * year they are complete: a migrated business has an opening-balance charge in the year before
 * it, which must not count as books). When that is not set, coverage starts at the first year
 * holding a record with a profit-and-loss sort code. A year before it is `null`: the books say
 * nothing about it, and `profitLossByYears` would give it zero amounts. A covered year with nothing
 * in it is a real 0. With neither an `initialAccounterYear` nor a profit-and-loss record, no year
 * is covered.
 */
export function partBBooksOf(
  ledger: PartBLedger,
  year: number,
  options: PartBBooksOptions,
): Report973PartBBooks {
  const firstCoveredYear = options.initialAccounterYear ?? firstProfitLossYear(ledger);
  const covered = partBYears(year).filter(
    found => firstCoveredYear !== null && found >= firstCoveredYear,
  );
  const computed = profitLossByYears(
    ledger.ledgerRecords,
    ledger.financialEntitiesById,
    covered,
    ledger.classificationTimeline,
  );
  const years: Record<number, { revenue: number; rdExpenses: number } | null> = {};
  for (const found of partBYears(year)) {
    const amounts = covered.includes(found) ? computed.get(found)?.amounts : undefined;
    years[found] =
      amounts === undefined
        ? null
        : {
            revenue: amounts.revenue.amount,
            // the P&L books expenses as negative amounts; `0 -` also turns -0 into 0
            rdExpenses: 0 - amounts.researchAndDevelopmentExpenses.amount,
          };
  }
  const workerNames: Record<string, string> = {};
  for (const row of options.salaryRows) {
    const id = row.employee_id;
    const name = id ? ledger.financialEntitiesById.get(id)?.name : undefined;
    if (id && name) {
      workerNames[id] = name;
    }
  }
  return { years, salary: salaryBookingOf(ledger, year, options), workerNames };
}

/**
 * The GAAP R&D of each of `years` (NIS, positive for an expense), the R&D line of the profit and
 * loss report by `profitLossByYears`. It is read from the books by the profit and loss, not from
 * the lines Part D extracts, so `973.partD.booksMismatch` compares two independent readings.
 */
export function gaapRndByYearOf(
  ledger: Pick<PartBLedger, 'ledgerRecords' | 'financialEntitiesById' | 'classificationTimeline'>,
  years: readonly number[],
): Record<number, number> {
  const computed = profitLossByYears(
    ledger.ledgerRecords,
    ledger.financialEntitiesById,
    years,
    ledger.classificationTimeline,
  );
  return Object.fromEntries(
    years.map(found => [
      found,
      // the P&L books expenses as negative amounts; `0 -` also turns -0 into 0
      0 - (computed.get(found)?.amounts.researchAndDevelopmentExpenses.amount ?? 0),
    ]),
  );
}

/** Text for an issue: only a `GraphQLError`-like message is meant for users. */
function failureReason(error: unknown, fallback: string): string {
  return error instanceof GraphQLError ? error.message : fallback;
}

/** What Part D reads of a business: its role, relation to the owner and country. */
export function mapPartDCounterparty(
  business: Pick<
    IGetBusinessesByIdsResult,
    'id' | 'name' | 'rnd_role' | 'related_party_relation' | 'country'
  >,
): PartDCounterparty {
  return {
    id: business.id,
    name: business.name,
    rndRole: business.rnd_role,
    relation: business.related_party_relation,
    country: business.country,
  };
}

/**
 * The businesses on the other side of the R&D lines. An id that is no business (a tax category on
 * both sides of a record, say) is left out, and the line gets the defaults. A failed read throws:
 * the caller reports it, since classifying lines without their counterparties would put every
 * subcontractor in the default row.
 */
async function loadPartDCounterparties(
  injector: Injector,
  lines: readonly PartDLine[],
): Promise<PartDCounterparty[]> {
  const ids = [
    ...new Set(lines.flatMap(line => (line.counterpartyId ? [line.counterpartyId] : []))),
  ];
  if (ids.length === 0) {
    return [];
  }
  const businesses = await injector.get(BusinessesProvider).getBusinessByIdLoader.loadMany(ids);
  return businesses.flatMap(business => {
    if (business instanceof Error) {
      throw business;
    }
    return business ? [mapPartDCounterparty(business)] : [];
  });
}

/**
 * Loads everything the report reads for an owner and tax year. The caller has authorised the
 * owner (`resolveReport973Owner`) and checked the year.
 *
 * The sources are independent and load in parallel; only the salaries wait for the regimes, which
 * say which two years make the baseline.
 *
 * - The books (the taxable income of the tax report) go through `withActiveOwnerBooks`, so they
 *   are only read for the active business: the excess trip expenses in it are still converted with
 *   the active business's currencies (see `active-owner-books.helper.ts`). A skipped or failed
 *   load is reported, never thrown.
 * - Field 5 is only asked of a preferred enterprise. The 901א competitiveness comes from the same
 *   loader's records and builder as `report901a`; a failure is reported, and the field is left to
 *   the profile.
 */
export async function loadReport973Data(
  injector: Injector,
  ownerId: string,
  year: number,
): Promise<Report973Data> {
  // the regimes of the year, derived once and shared by the sources that depend on them
  const incentivesPromise = injector
    .get(TaxIncentivesProvider)
    .getRegimesByOwnerIdLoader.load(ownerId)
    .then(rows => taxIncentivesForYear(rows.map(mapTaxIncentiveRegimeRow), year));

  const isTechnology = (incentives: TaxIncentivesDerivation) =>
    hasTechnologyRegime(regimeFamilies(incentives.activeRegimes.map(regime => regime.regime)));

  // Part E reads the baseline years and the tax year; Part B (technological enterprises) reads
  // Y-4 to Y
  const salariesPromise = incentivesPromise.then(async incentives => {
    const { firstBenefitYear } = incentives;
    const years = [
      ...new Set([
        ...(firstBenefitYear === null ? [] : partEBaselineYears(firstBenefitYear)),
        year,
        ...(isTechnology(incentives) ? partBYears(year) : []),
      ]),
    ];
    const rows = await injector
      .get(SalariesProvider)
      .getSalaryRecordsByEmployerAndYears(ownerId, years);
    return rows as Report973SalaryRow[];
  });

  const competitivenessPromise = incentivesPromise.then(
    async (incentives): Promise<Report973CompetitivenessOutcome> => {
      const families = regimeFamilies(incentives.activeRegimes.map(regime => regime.regime));
      if (!hasPreferredRegime(families)) {
        return { status: 'NOT_NEEDED' };
      }
      try {
        const { met } = await loadForm901aCompetitiveness(injector, ownerId, year);
        return { status: 'LOADED', met };
      } catch (error) {
        console.error(`The 901א competitiveness for the form 973 of ${year} failed:`, error);
        return {
          status: 'FAILED',
          reason: failureReason(error, 'see the server log'),
        };
      }
    },
  );

  // Part B reads the owner's ledger on its own: it does not need the session-scoped tax
  // computation, so it is available even when `books` is skipped or failed. A technological
  // enterprise's ledger is read once and shared with the tax computation.
  let ledgerPromise: Promise<OwnerLedger> | undefined;
  const ownerLedger = () => (ledgerPromise ??= loadOwnerLedger(injector, ownerId, year));

  const rawBooksPromise = withActiveOwnerBooks(
    () => isActiveReportOwner(injector, ownerId),
    async () =>
      loadAnnualTaxData(
        injector,
        ownerId,
        year,
        (await incentivesPromise.then(isTechnology)) ? await ownerLedger() : undefined,
      ),
    // the owner check already ran: its own failures (FORBIDDEN included) propagate
    { noActiveBusiness: 'THROW', loadFailure: 'CAPTURE' },
  );
  const booksPromise = rawBooksPromise.then((outcome): Report973BooksOutcome => {
    switch (outcome.status) {
      case 'LOADED': {
        const { taxableIncomeAmount, specialTaxableIncome } = outcome.data.taxAmounts;
        return {
          status: 'LOADED',
          taxableIncomeAmount,
          specialTaxableIncomeAmount: specialTaxableIncome.amount,
        };
      }
      case 'SKIPPED':
        return { status: 'SKIPPED' };
      case 'FAILED':
        console.error(`The books for the form 973 of ${year} failed:`, outcome.error);
        return {
          status: 'FAILED',
          reason: failureReason(outcome.error, 'see the server log'),
        };
    }
  });

  const partBBooksPromise = Promise.all([incentivesPromise, salariesPromise]).then(
    async ([incentives, salaryRows]): Promise<Report973PartBBooksOutcome> => {
      if (!isTechnology(incentives)) {
        return { status: 'NOT_NEEDED' };
      }
      try {
        return {
          status: 'LOADED',
          books: await loadPartBBooks(injector, ownerId, year, await ownerLedger(), salaryRows),
        };
      } catch (error) {
        console.error(`The Part B books for the form 973 of ${year} failed:`, error);
        return { status: 'FAILED', reason: failureReason(error, 'see the server log') };
      }
    },
  );
  const assetsPromise = injector
    .get(BenefitedIntangibleAssetsProvider)
    .getAssetsByOwnerIdLoader.load(ownerId)
    .then(
      (rows): Pick<Report973Data, 'assets' | 'assetsLoad'> => ({
        assets: rows.map(mapBenefitedIntangibleAssetRow),
        assetsLoad: { status: 'LOADED' },
      }),
      (error): Pick<Report973Data, 'assets' | 'assetsLoad'> => {
        console.error(`The benefited intangible assets for the form 973 of ${year} failed:`, error);
        return {
          assets: [],
          assetsLoad: { status: 'FAILED', reason: failureReason(error, 'see the server log') },
        };
      },
    );

  // Part D reads the R&D lines from the owner's ledger Part B reads (from the start of the books
  // through the end of the year), so a technological enterprise's ledger is read once. Like Part B
  // it does not need the session-scoped tax computation.
  // the cumulative Part D profile; a failed read is kept, not thrown, so the report can say so
  // (`973.partD.unavailable`) instead of failing
  const partDProfilePromise = injector
    .get(Report973ProfileProvider)
    .getPartDProfile(ownerId, year)
    .then(
      (profile): { profile: Report973EffectivePartDProfile } | { error: unknown } => ({ profile }),
      (error: unknown) => ({ error }),
    );
  const partDPromise = Promise.all([incentivesPromise, assetsPromise, partDProfilePromise]).then(
    async ([incentives, loadedAssets, partDProfileOutcome]): Promise<Report973PartDLoad> => {
      if (!isTechnology(incentives)) {
        return { status: 'NOT_NEEDED' };
      }
      if ('error' in partDProfileOutcome) {
        console.error(
          `The Part D profile for the form 973 of ${year} failed:`,
          partDProfileOutcome.error,
        );
        return {
          status: 'FAILED',
          reason: failureReason(partDProfileOutcome.error, 'see the server log'),
        };
      }
      try {
        const ledger = await ownerLedger();
        const lines = extractRndLines(
          ledger.ledgerRecords,
          ledger.financialEntitiesById,
          recordYear => entitiesOfYear(ledger, recordYear),
        );
        const [counterparties, adminContext] = await Promise.all([
          loadPartDCounterparties(injector, lines),
          injector.get(AdminContextProvider).adminContextByOwnerIdLoader.load(ownerId),
        ]);
        const firstYear = Math.min(
          year,
          ...loadedAssets.assets.map(asset => Number(asset.developmentStartDate.slice(0, 4))),
        );
        const years = Array.from({ length: year - firstYear + 1 }, (_, index) => firstYear + index);
        return {
          status: 'LOADED',
          lines,
          counterparties,
          gaapRndByYear: gaapRndByYearOf(ledger, years),
          foreignDevelopmentTaxCategoryId:
            adminContext?.general.taxCategories.developmentForeignTaxCategoryId ?? null,
        };
      } catch (error) {
        console.error(`The R&D lines for the form 973 of ${year} failed:`, error);
        return { status: 'FAILED', reason: failureReason(error, 'see the server log') };
      }
    },
  );

  const [
    incentives,
    identity,
    profileRow,
    effectivePartEBaseline,
    salaryRows,
    books,
    partBBooks,
    competitiveness,
    vcInvestmentYear,
    loadedAssets,
    partD,
    partDProfileOutcome,
  ] = await Promise.all([
    incentivesPromise,
    loadCompanyIdentity(injector, ownerId, year),
    injector.get(Report973ProfileProvider).getProfileByOwnerAndYearLoader.load({ ownerId, year }),
    injector.get(Report973ProfileProvider).getLatestPartEBaseline(ownerId, year),
    salariesPromise,
    booksPromise,
    partBBooksPromise,
    competitivenessPromise,
    injector
      .get(AdminBusinessesProvider)
      .getAdminBusinessByIdLoader.load(ownerId)
      .then(admin => admin?.vc_investment_year ?? null),
    assetsPromise,
    partDPromise,
    partDProfilePromise,
  ]);
  const partDProfile = 'profile' in partDProfileOutcome ? partDProfileOutcome.profile : undefined;

  return {
    year,
    incentives,
    identity,
    profile: mapReport973ProfileRow(profileRow, ownerId, year),
    effectivePartEBaseline,
    salaryRows,
    vcInvestmentYear,
    books,
    partBBooks,
    competitiveness,
    ...loadedAssets,
    partD,
    partDProfile,
  };
}

/**
 * Part B's books figures of the owner, from the owner's ledger. The settings come from the owner's
 * own admin context (never the session's): `initialAccounterYear` says where the books start, and
 * the salary categories tell the gross-salary lines apart. A failure to read the admin context is
 * logged and leaves both unknown: coverage then starts at the first profit-and-loss record, and the
 * salary is not classified from the settings.
 */
async function loadPartBBooks(
  injector: Injector,
  ownerId: string,
  year: number,
  ledger: OwnerLedger,
  salaryRows: readonly Report973SalaryRow[],
): Promise<Report973PartBBooks> {
  let context: AdminContext | null | undefined;
  try {
    context = await injector.get(AdminContextProvider).adminContextByOwnerIdLoader.load(ownerId);
  } catch (error) {
    console.error(`The admin context for the form 973 of ${year} failed:`, error);
  }
  return partBBooksOf(ledger, year, {
    initialAccounterYear: context?.initialAccounterYear ?? null,
    salaries: context?.salaries ?? null,
    generalTaxCategories: context?.general.taxCategories ?? null,
    salaryRows,
  });
}
