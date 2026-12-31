import { applyOverrides, computedCell, finiteOrNull, roundHalfAwayFromZero } from './cells.js';
import { PART_D_RATIO_CELL, partDCellId } from './form-layout.js';
import type { BenefitedIntangibleAsset } from './part-c.js';
import { hasTechnologyRegime } from './regime.js';
import { issue, type Form973Issue } from './rules.js';
import {
  PART_D_COLUMNS,
  PART_D_DETAIL_ROWS,
  type Form973Cell,
  type Form973CellOverrides,
  type Form973RegimeFamily,
  type PartDColumn,
  type PartDDetailRow,
  type PartDLocation,
  type RelatedPartyRelation,
  type RndRole,
} from './types.js';

/**
 * One R&D line of the books: what one ledger record put on an R&D tax category (sort codes 920 to
 * 925, 930 and 931) and with whom. The server module extracts these from the ledger; Part D never
 * sees the ledger itself.
 */
export interface PartDLine {
  chargeId: string;
  /** The R&D tax category (financial entity) the line posts to. */
  taxCategoryId: string;
  taxCategoryName: string | null;
  /** The sort code of the tax category: 920 to 925, 930 or 931. */
  sortCode: number;
  /** The business on the other side of the record; `null` when there is none. */
  counterpartyId: string | null;
  /** The ISO date (`YYYY-MM-DD`) of the ledger record's invoice date. */
  date: string;
  /** NIS, an expense positive (a credit to the R&D category, a refund, is negative). */
  amount: number;
}

/** What Part D knows about a counterparty (`businesses`). */
export interface PartDCounterparty {
  id: string;
  name: string | null;
  /**
   * `null` = the default role by origin: a line on the foreign development tax category, a
   * counterparty whose country is not Israel, or sort code 924 is subcontractor work; anything else
   * is direct.
   */
  rndRole: RndRole | null;
  /** `null` = unrelated. */
  relation: RelatedPartyRelation | null;
  /**
   * The ISO 3166-1 alpha-3 code; `null` = not known, taken as Israel. Note that
   * `businesses.country` defaults to ISR, so a foreign vendor nobody fixed reads as Israeli.
   */
  country: string | null;
}

/** A capitalised acquisition of knowledge, which is not in the R&D ledger (row 21). */
export interface PartDKnowledgeAcquisition {
  description?: string | null;
  /** NIS: the seller's R&D under regulation 4 or 7, or the full acquisition cost otherwise. */
  amount: number;
  /** The year of the acquisition: counted only when it is inside the period Part D counts. */
  year: number;
  /** Whether the seller (the R&D) is in Israel. */
  location: PartDLocation;
  /** Whether regulation 4 or 7 makes the amount qualifying. */
  qualifying: boolean;
}

/**
 * A person's classification of the lines of one charge under one tax category. Each member is
 * optional: an absent member keeps what the rules computed.
 */
export interface PartDClassificationOverride {
  chargeId: string;
  taxCategoryId: string;
  row?: PartDDetailRow | null;
  location?: PartDLocation | null;
  qualifying?: boolean | null;
  /**
   * The profile year the entry was saved on. Only reported (`PartDClassificationRow.overrideYear`);
   * the later entry of a key has already replaced the earlier ones.
   */
  year?: number | null;
}

export interface PartDInput {
  taxYear: number;
  /** The families of the regimes active in the year (see `regimeFamilies`). */
  regimes: readonly Form973RegimeFamily[];
  /**
   * The benefited intangible assets active in the tax year (`PartCResult.activeAssets`). They are
   * pooled: the form has one Part D, and Part C warns when a per-asset annex would be needed.
   */
  assets: readonly BenefitedIntangibleAsset[];
  /**
   * The company's R&D lines of the books, whatever their date (the part picks the ones from the
   * pool start through the tax year). `null` = the books could not be read.
   */
  lines: readonly PartDLine[] | null;
  /** The businesses the lines name; a line whose counterparty is missing here gets the defaults. */
  counterparties?: readonly PartDCounterparty[];
  /**
   * The GAAP R&D (profit and loss, sort codes 920 to 925, 930 and 931; NIS, positive) by calendar
   * year, for `973.partD.booksMismatch`. A missing or `null` year is unknown: the check is skipped.
   * The loader will take it from `profitLossByYears`.
   */
  gaapRndByYear?: Readonly<Record<number, number | null>>;
  /** Whether R&D by an unrelated party abroad is qualifying. Default `true`. */
  unrelatedAbroadQualifying?: boolean;
  /**
   * Row 21 acquisitions that are not in the ledger. Each is counted only when its year is from the
   * year the lines are counted from through the tax year.
   */
  knowledgeAcquisitions?: readonly PartDKnowledgeAcquisition[];
  /**
   * The owner's foreign-development tax category (`developmentForeignTaxCategoryId` of the admin
   * context): a line on it with no R&D role set is subcontractor work, not direct.
   */
  foreignDevelopmentTaxCategoryId?: string | null;
  /**
   * The tax categories of R&D tools that were used in Israel (software, cloud services and the like
   * the company's own developers work with). A line on one of them is the enterprise's own R&D in
   * Israel (row 20, Israel), whatever the country of the vendor: the place of a tool is where it is
   * used, not where it is bought. The list applies to every line the part counts, whatever its
   * year. Default none.
   */
  toolsInIsraelTaxCategoryIds?: readonly string[];
  classificationOverrides?: readonly PartDClassificationOverride[];
  /** The ISO code that is Israel in `PartDCounterparty.country`. Default `ISR`. */
  israelCountry?: string;
  /** Cell overrides, already checked (`checkOverrides`). */
  overrides?: Form973CellOverrides;
}

/** What decided the classification of a row of the table. */
export type PartDClassificationSource = 'DEFAULT' | 'BUSINESS' | 'PROFILE' | 'OVERRIDE';

/**
 * One row of the classification table: the R&D lines of one counterparty under one tax category
 * that the part classified the same way. Lines of the same counterparty and category that were
 * classified differently (an override of some charges) are separate rows.
 */
export interface PartDClassificationRow {
  /** A stable key: the same classification of the same counterparty and category. */
  id: string;
  counterpartyId: string | null;
  counterpartyName: string | null;
  taxCategoryId: string;
  taxCategoryName: string | null;
  sortCode: number;
  /** NIS, rounded to the agora. */
  amount: number;
  row: PartDDetailRow;
  location: PartDLocation;
  qualifying: boolean;
  /**
   * `OVERRIDE`: a classification override of the profile; `PROFILE`: the profile lists the tax
   * category as R&D tools used in Israel, which changed the row or the place; `BUSINESS`: the
   * counterparty's role, relation or country decided; `DEFAULT`: the defaults (sort code, Israel)
   * did.
   */
  source: PartDClassificationSource;
  /** The charges of the lines, sorted: what a classification override is keyed by. */
  chargeIds: string[];
  /**
   * The profile year of the override in force for these lines (its `year`); `null` when `source`
   * is not `OVERRIDE`, or when the entry carries no year.
   */
  overrideYear: number | null;
}

export interface PartDResult {
  /** A technological enterprise is active: otherwise the part is crossed out (no cells, no issues). */
  applicable: boolean;
  cells: Form973Cell[];
  /**
   * The nexus ratio, from 0 to 1 (an override of the row 27 cell is in percent and is divided by
   * 100); `null` when it cannot be computed.
   */
  nexusRatio: number | null;
  /** Total qualifying (row 25) and total R&D (row 26) after overrides, NIS; `null` = not known. */
  qualifyingRd: number | null;
  totalRd: number | null;
  classification: PartDClassificationRow[];
  /** The first date whose R&D lines the part counted (ISO), or `null` when it counted none. */
  startDate: string | null;
  issues: Form973Issue[];
}

const TOLERANCE = 1;

/** The sort code of R&D subcontractors, the default row 22 or 23 for its lines. */
const SUBCONTRACTORS_SORT_CODE = 924;

/** The sort codes of R&D salaries: direct R&D wherever the worker is. */
const SALARY_SORT_CODES: readonly number[] = [930, 931];

/** `YYYY-MM-DD` naming a real day. */
function isIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

function roundCents(value: number): number {
  return roundHalfAwayFromZero(value * 100) / 100;
}

/** The pool of the active assets: where the R&D ledger is read from and the opening balance. */
interface Pool {
  /** The earliest development start date of the pool (ISO), `null` when one is not a date. */
  developmentStart: string | null;
  openingQualifying: number;
  openingTotal: number;
  /** The distinct `opening_as_of_year`s of the assets that have an opening balance. */
  openingYears: number[];
  /** The ISO date the R&D lines are counted from. */
  startDate: string | null;
  /**
   * The assets developed before `startDate` that have no opening balance to cover the years in
   * between (another pooled asset's opening moved the start forward).
   */
  gapAssets: BenefitedIntangibleAsset[];
  /** The assets whose opening balance is as of a year that is not before the tax year. */
  lateOpeningAssets: BenefitedIntangibleAsset[];
}

function poolOf(assets: readonly BenefitedIntangibleAsset[], taxYear: number): Pool {
  const starts = assets.map(asset => asset.developmentStartDate);
  const valid = starts.every(isIsoDate);
  const developmentStart = valid && starts.length > 0 ? starts.toSorted()[0]! : null;
  const withOpening = assets.filter(
    asset =>
      (asset.openingTotalRd > 0 || asset.openingQualifyingRd > 0) && asset.openingAsOfYear !== null,
  );
  const openingYears = [...new Set(withOpening.map(asset => asset.openingAsOfYear!))].toSorted(
    (a, b) => a - b,
  );
  let startDate = developmentStart;
  if (developmentStart !== null && openingYears.length > 0) {
    const afterOpening = `${openingYears[openingYears.length - 1]! + 1}-01-01`;
    startDate = afterOpening > developmentStart ? afterOpening : developmentStart;
  }
  const gapAssets =
    startDate === null
      ? []
      : assets.filter(
          asset =>
            asset.developmentStartDate < startDate &&
            asset.openingAsOfYear === null &&
            !withOpening.includes(asset),
        );
  return {
    developmentStart,
    gapAssets,
    lateOpeningAssets: withOpening.filter(asset => asset.openingAsOfYear! >= taxYear),
    openingQualifying: withOpening.reduce((sum, asset) => sum + asset.openingQualifyingRd, 0),
    openingTotal: withOpening.reduce((sum, asset) => sum + asset.openingTotalRd, 0),
    openingYears,
    startDate,
  };
}

interface ClassifiedLine {
  line: PartDLine;
  counterparty: PartDCounterparty | undefined;
  row: PartDDetailRow;
  location: PartDLocation;
  qualifying: boolean;
  source: PartDClassificationSource;
  /** `qualifying` was decided by the `unrelatedAbroadQualifying` setting. */
  decidedBySetting: boolean;
  /** The foreign development tax category alone made the line abroad (the country said Israel or nothing). */
  decidedByCategory: boolean;
  /**
   * The profile's list of R&D tools used in Israel made the line direct R&D in Israel, where the
   * vendor's country, the sort code or the foreign development tax category said otherwise.
   */
  decidedByTools: boolean;
  /**
   * `decidedByTools` on a line that sort code 924 or the foreign development tax category mark as
   * subcontractor work: the list overruled the bookkeeper's own statement.
   */
  toolsOverSubcontractor: boolean;
  /** The profile year of the override that applied; `null` without one. */
  overrideYear: number | null;
}

/**
 * Classifies one line.
 *
 * - **Role**: the counterparty's `rndRole`; without one, by origin: a line on the foreign
 *   development tax category, a counterparty whose country is not Israel, or sort code 924 is a
 *   subcontractor; anything else is direct. A salary line (sort code 930 or 931) is direct even
 *   when its counterparty is abroad (a worker abroad is row 20 abroad), unless it is on the foreign
 *   development tax category.
 * - **R&D tools used in Israel**: a line on a tax category the profile lists as such
 *   (`toolsInIsraelTaxCategoryIds`) is direct (row 20) and in Israel, whatever the vendor's
 *   country, the sort code or the foreign development tax category say: a tool is used where the
 *   developers are, not where it is bought. It does not apply to a counterparty with an explicit
 *   `rndRole` or a relation to the owner (those are the more specific statements, and R&D bought
 *   from a related party is never the enterprise's own), to a salary line, or to a charge an
 *   override moves to another row (its place is then the country's). A place override still wins.
 * - **Row**: direct 20, knowledge acquisition 21, loaned employer 24; a subcontractor is related
 *   (row 22) when the counterparty has a relation, else unrelated (row 23).
 * - **Location**: the counterparty's country, whatever the row (not known = Israel), except that a
 *   line on the foreign development tax category is abroad even when the country says Israel or
 *   nothing: the category is the bookkeeper's explicit statement. A counterparty with an explicit
 *   `rndRole` follows its country instead (the role is the more specific statement; an explicit
 *   DIRECT is the company's own branch abroad). A default direct line never has a foreign
 *   counterparty, since that makes it a subcontractor.
 * - **Qualifying**: row 21 is not (the acquisition cost is, unless a profile input says regulation
 *   4 or 7 applies). In Israel it is. Abroad it is not when related; when unrelated the profile
 *   setting decides.
 * - A classification override of the charge and tax category replaces the row, the location or
 *   the qualifying answer; a replaced row without a replaced location keeps the location of the
 *   country.
 */
function classifyLine(
  line: PartDLine,
  counterparty: PartDCounterparty | undefined,
  override: PartDClassificationOverride | undefined,
  settings: {
    unrelatedAbroadQualifying: boolean;
    israelCountry: string;
    foreignDevelopmentTaxCategoryId: string | null;
    toolsInIsraelTaxCategoryIds: ReadonlySet<string>;
  },
): ClassifiedLine {
  const role = counterparty?.rndRole ?? null;
  const relation = counterparty?.relation ?? null;
  const country = counterparty?.country ?? null;
  const abroadByCountry = country !== null && country !== settings.israelCountry;
  const onForeignCategory =
    settings.foreignDevelopmentTaxCategoryId !== null &&
    line.taxCategoryId === settings.foreignDevelopmentTaxCategoryId;
  const salaryLine = SALARY_SORT_CODES.includes(line.sortCode);
  const subcontractorByOrigin =
    onForeignCategory ||
    (!salaryLine && (abroadByCountry || line.sortCode === SUBCONTRACTORS_SORT_CODE));
  // R&D tools used in Israel: the enterprise's own R&D, in Israel. Not for a business with a role
  // or a relation (those are the more specific statements, and a related party is never the
  // enterprise's own R&D), not for a salary line (a worker is not a tool), and not when an
  // override puts the charge in another row (its place is then the country's, as for any line).
  const toolsInIsrael =
    role === null &&
    relation === null &&
    !salaryLine &&
    (override?.row == null || override.row === 20) &&
    settings.toolsInIsraelTaxCategoryIds.has(line.taxCategoryId);
  const defaultRole: RndRole = subcontractorByOrigin && !toolsInIsrael ? 'SUBCONTRACTOR' : 'DIRECT';
  const effectiveRole: RndRole = role ?? defaultRole;

  const rowOfRole = (): PartDDetailRow => {
    switch (effectiveRole) {
      case 'DIRECT':
        return 20;
      case 'KNOWLEDGE_ACQUISITION':
        return 21;
      case 'SUBCONTRACTOR':
        return relation === null ? 23 : 22;
      case 'LOANED_EMPLOYER':
        return 24;
    }
  };

  let row = rowOfRole();
  const abroadByCategory = onForeignCategory && role === null && !abroadByCountry && !toolsInIsrael;
  let location: PartDLocation =
    !toolsInIsrael && (abroadByCountry || abroadByCategory) ? 'ABROAD' : 'ISRAEL';
  // the list changed something only where the origin said subcontractor or abroad
  const changedByTools = toolsInIsrael && (subcontractorByOrigin || abroadByCountry);
  const businessDecided =
    role !== null || relation !== null || (!toolsInIsrael && (abroadByCountry || abroadByCategory));

  const hasOverride =
    override !== undefined &&
    (override.row != null || override.location != null || override.qualifying != null);
  if (hasOverride) {
    if (override.row != null) {
      row = override.row;
    }
    if (override.location != null) {
      location = override.location;
    }
  }
  const decidedByCategory = abroadByCategory && location === 'ABROAD' && override?.location == null;
  const decidedByTools = changedByTools && override?.location == null;

  const related = row === 22 || (row !== 23 && relation !== null);
  let qualifying: boolean;
  let decidedBySetting = false;
  if (row === 21) {
    qualifying = false;
  } else if (location === 'ISRAEL') {
    qualifying = true;
  } else if (related) {
    qualifying = false;
  } else {
    qualifying = settings.unrelatedAbroadQualifying;
    decidedBySetting = true;
  }
  if (hasOverride && override.qualifying != null) {
    qualifying = override.qualifying;
    decidedBySetting = false;
  }

  return {
    line,
    counterparty,
    row,
    location,
    qualifying,
    source: hasOverride
      ? 'OVERRIDE'
      : changedByTools
        ? 'PROFILE'
        : businessDecided
          ? 'BUSINESS'
          : 'DEFAULT',
    decidedBySetting,
    decidedByCategory,
    decidedByTools,
    toolsOverSubcontractor:
      decidedByTools && (onForeignCategory || line.sortCode === SUBCONTRACTORS_SORT_CODE),
    overrideYear: hasOverride ? (override.year ?? null) : null,
  };
}

function sumOrNull(values: readonly (number | null)[], extra = 0): number | null {
  const present = values.filter((value): value is number => value !== null);
  if (present.length === 0 && extra === 0) {
    return null;
  }
  return present.reduce((sum, value) => sum + value, extra);
}

function numberOf(cell: Form973Cell | undefined): number | null {
  return typeof cell?.value === 'number' ? finiteOrNull(cell.value) : null;
}

type Leaves = Record<
  PartDDetailRow,
  Record<
    'israelQualifying' | 'israelNonQualifying' | 'abroadQualifying' | 'abroadNonQualifying',
    number | null
  >
>;

function emptyLeaves(value: number | null): Leaves {
  const rows = {} as Leaves;
  for (const row of PART_D_DETAIL_ROWS) {
    rows[row] = {
      israelQualifying: value,
      israelNonQualifying: value,
      abroadQualifying: value,
      abroadNonQualifying: value,
    };
  }
  return rows;
}

/**
 * Builds Part D (field 19): the R&D expenses of the enterprise since the development of its
 * benefited asset began, and the nexus ratio.
 *
 * - **The part applies** to a technological enterprise (PTE or SPTE). For any other company it is
 *   crossed out: no cells, no issue, and an override of one of its cells is ignored.
 * - **The pool.** The assets active in the tax year are pooled (the company's R&D lines are not
 *   attributed to an asset). The pool starts at the earliest development start date. Opening
 *   balances stay per asset and are summed. With an opening balance the lines are counted from the
 *   year after the latest `openingAsOfYear` (or the pool start, if later) through the tax year, and
 *   the balance is added to rows 25 and 26 (in the Israel columns). Opening balances as of
 *   different years raise `973.partD.openingYearsDiffer`.
 * - **Rows 20 to 24** come from the classified lines (see `classifyLine`); row 21 also takes the
 *   capitalised acquisitions of the profile whose year is inside the period. Each cell is rounded
 *   to whole shekels. The total columns are Israel plus abroad and take no override. Row 26 is the
 *   column sum of rows 20 to 24 in all six columns (plus the opening balance in the Israel
 *   columns); row 25 carries the three qualifying columns only (its non-qualifying cells are
 *   crossed).
 * - **Row 27** is `min(1, 1.3 × row 25 total qualifying / row 26 total)` (the total being
 *   qualifying plus non-qualifying), in one cell over the total columns.
 * - **Issues.** `973.partD.notComputed` when there is no asset, no usable development start, no
 *   books or no R&D at all (the cells are then blank, never 0); `973.partD.booksMismatch`;
 *   `973.partD.qualifyingAboveTotal`; `973.partD.ratioBelowOne`; `973.partD.negativeCell`;
 *   `973.partD.directRelated`; `973.partD.poolGap`; `973.partD.openingYearTooLate`;
 *   `973.partD.unmatchedOverride`; `973.partD.qualifyingRowsDiffer`; and the stated assumptions `973.partD.unrelatedAbroadAssumed`,
 *   `973.partD.foreignCategoryAbroad`, `973.partD.toolsInIsrael`,
 *   `973.partD.toolsSubcontractorCategory`, `973.partD.unmatchedToolsCategory`,
 *   `973.partD.loanedEmployer` and
 *   `973.partD.openingAssumedIsrael`.
 */
export function buildPartD(input: PartDInput): PartDResult {
  const applicable = hasTechnologyRegime(input.regimes);
  if (!applicable) {
    return {
      applicable,
      cells: [],
      nexusRatio: null,
      qualifyingRd: null,
      totalRd: null,
      classification: [],
      startDate: null,
      issues: [],
    };
  }

  const overrides = input.overrides ?? {};
  const issues: Form973Issue[] = [];
  const israelCountry = input.israelCountry ?? 'ISR';
  const unrelatedAbroadQualifying = input.unrelatedAbroadQualifying ?? true;
  const pool = poolOf(input.assets, input.taxYear);
  const foreignDevelopmentTaxCategoryId = input.foreignDevelopmentTaxCategoryId ?? null;
  const toolsInIsraelTaxCategoryIds = new Set(input.toolsInIsraelTaxCategoryIds ?? []);

  let problem: string | null = null;
  if (input.assets.length === 0) {
    problem = `No benefited intangible asset is active in ${input.taxYear}, so there is no asset to measure the R&D of.`;
  } else if (pool.developmentStart === null) {
    problem =
      'A benefited intangible asset has no valid development start date, so the R&D cannot be counted from it.';
  } else if (input.lines === null) {
    problem = 'The books could not be read, so the R&D lines are not known.';
  }

  // the lines of the pool: from its start through the tax year
  const startDate = problem === null ? pool.startDate : null;
  const endDate = `${input.taxYear}-12-31`;
  const counterparties = new Map((input.counterparties ?? []).map(entry => [entry.id, entry]));
  const overrideByKey = new Map(
    (input.classificationOverrides ?? []).map(entry => [
      `${entry.chargeId}\u0000${entry.taxCategoryId}`,
      entry,
    ]),
  );
  const classified: ClassifiedLine[] =
    problem === null && startDate !== null
      ? (input.lines ?? [])
          .filter(line => line.date >= startDate && line.date <= endDate)
          .map(line =>
            classifyLine(
              line,
              line.counterpartyId === null ? undefined : counterparties.get(line.counterpartyId),
              overrideByKey.get(`${line.chargeId}\u0000${line.taxCategoryId}`),
              {
                unrelatedAbroadQualifying,
                israelCountry,
                foreignDevelopmentTaxCategoryId,
                toolsInIsraelTaxCategoryIds,
              },
            ),
          )
      : [];

  // leaves: the sum of the classified lines and the acquisitions, by row and column, before rounding
  const raw: Record<PartDDetailRow, Record<PartDColumn, number>> = {} as never;
  const rawLeaf = (
    row: PartDDetailRow,
    location: PartDLocation,
    qualifying: boolean,
  ): PartDColumn =>
    `${location === 'ISRAEL' ? 'israel' : 'abroad'}${qualifying ? 'Qualifying' : 'NonQualifying'}`;
  for (const row of PART_D_DETAIL_ROWS) {
    raw[row] = Object.fromEntries(PART_D_COLUMNS.map(column => [column, 0])) as Record<
      PartDColumn,
      number
    >;
  }
  for (const entry of classified) {
    raw[entry.row][rawLeaf(entry.row, entry.location, entry.qualifying)] += entry.line.amount;
  }
  if (problem === null) {
    const startYear = Number((startDate ?? '').slice(0, 4));
    for (const acquisition of input.knowledgeAcquisitions ?? []) {
      // only the acquisitions inside the period the part counts: after the opening balance's year
      if (acquisition.year >= startYear && acquisition.year <= input.taxYear) {
        raw[21][rawLeaf(21, acquisition.location, acquisition.qualifying)] += acquisition.amount;
      }
    }
  }

  const computedLeaves: Leaves = emptyLeaves(null);
  if (problem === null) {
    for (const row of PART_D_DETAIL_ROWS) {
      for (const column of PART_D_COLUMNS) {
        if (column.startsWith('total')) {
          continue;
        }
        computedLeaves[row][column as keyof Leaves[PartDDetailRow]] = roundHalfAwayFromZero(
          raw[row][column],
        );
      }
    }
  }

  const openingQualifying = problem === null ? pool.openingQualifying : 0;
  const openingTotal = problem === null ? pool.openingTotal : 0;

  // cells: the Israel and abroad columns, then the totals derived from the cells after overrides
  const cells: Form973Cell[] = [];
  const finalOf = new Map<string, number | null>();
  // a total column is the sum of the cells next to it: it takes no override (`checkOverrides`
  // reports one), so a caller that skipped the check still gets the sum
  const place = (cell: Form973Cell, overridable = true): number | null => {
    const [final] = overridable ? applyOverrides([cell], overrides) : [cell];
    cells.push(final!);
    const value = numberOf(final);
    finalOf.set(final!.id, value);
    return value;
  };
  const get = (id: string) => finalOf.get(id) ?? null;

  for (const row of PART_D_DETAIL_ROWS) {
    for (const column of [
      'israelQualifying',
      'israelNonQualifying',
      'abroadQualifying',
      'abroadNonQualifying',
    ] as const) {
      place(computedCell(partDCellId(row, column), computedLeaves[row][column]));
    }
    place(
      computedCell(
        partDCellId(row, 'totalQualifying'),
        sumOrNull([
          get(partDCellId(row, 'israelQualifying')),
          get(partDCellId(row, 'abroadQualifying')),
        ]),
      ),
      false,
    );
    place(
      computedCell(
        partDCellId(row, 'totalNonQualifying'),
        sumOrNull([
          get(partDCellId(row, 'israelNonQualifying')),
          get(partDCellId(row, 'abroadNonQualifying')),
        ]),
      ),
      false,
    );
  }
  // rows 25 and 26: the column sums of rows 20 to 24, the opening balance in the Israel columns.
  // Row 25 has the qualifying columns only, row 26 all six (the form leaves the non-qualifying
  // cells of row 25 empty).
  const openingNonQualifying = Math.max(0, openingTotal - openingQualifying);
  const columnSum = (
    column: 'israelQualifying' | 'israelNonQualifying' | 'abroadQualifying' | 'abroadNonQualifying',
    opening: number,
  ) =>
    sumOrNull(
      PART_D_DETAIL_ROWS.map(row => get(partDCellId(row, column))),
      opening,
    );
  const totalRow = (row: 25 | 26) => {
    const id = (column: PartDColumn) => partDCellId(row, column);
    place(computedCell(id('israelQualifying'), columnSum('israelQualifying', openingQualifying)));
    if (row === 26) {
      place(
        computedCell(
          id('israelNonQualifying'),
          columnSum('israelNonQualifying', openingNonQualifying),
        ),
      );
    }
    place(computedCell(id('abroadQualifying'), columnSum('abroadQualifying', 0)));
    if (row === 26) {
      place(computedCell(id('abroadNonQualifying'), columnSum('abroadNonQualifying', 0)));
    }
    place(
      computedCell(
        id('totalQualifying'),
        sumOrNull([get(id('israelQualifying')), get(id('abroadQualifying'))]),
      ),
      false,
    );
    if (row === 26) {
      place(
        computedCell(
          id('totalNonQualifying'),
          sumOrNull([get(id('israelNonQualifying')), get(id('abroadNonQualifying'))]),
        ),
        false,
      );
    }
  };
  totalRow(25);
  totalRow(26);

  // row 25's total qualifying R&D, and row 26's total (qualifying plus non-qualifying)
  const qualifyingRd = get(partDCellId(25, 'totalQualifying'));
  const totalRd = sumOrNull([
    get(partDCellId(26, 'totalQualifying')),
    get(partDCellId(26, 'totalNonQualifying')),
  ]);
  const computedRatio =
    qualifyingRd === null || totalRd === null || totalRd <= 0
      ? null
      : Math.min(1, (1.3 * qualifyingRd) / totalRd);
  const ratioCell = place(
    computedCell(
      PART_D_RATIO_CELL,
      computedRatio === null ? null : roundHalfAwayFromZero(computedRatio * 10_000) / 100,
    ),
  );
  const ratioOverridden = cells.find(cell => cell.id === PART_D_RATIO_CELL)?.source === 'OVERRIDE';
  const overriddenRatio = ratioCell === null ? null : ratioCell / 100;
  const nexusRatio = ratioOverridden ? overriddenRatio : computedRatio;

  // ---- issues
  if (problem === null) {
    if (pool.openingYears.length > 1) {
      issues.push(
        issue(
          '973.partD.openingYearsDiffer',
          `The pooled assets have opening balances as of different years (${pool.openingYears.join(', ')}): R&D between ${pool.openingYears[0]} and ${pool.openingYears[pool.openingYears.length - 1]} may be missing, since the books are read from ${startDate} only. Give every pooled asset the same opening year, moving the earlier balance forward with the R&D of the years between.`,
          'D.assets',
        ),
      );
    }
    for (const asset of pool.lateOpeningAssets) {
      issues.push(
        issue(
          '973.partD.openingYearTooLate',
          `The opening balance of "${asset.description}" is as of ${asset.openingAsOfYear}, which is not before the tax year ${input.taxYear}: the books of ${input.taxYear} are not counted, the balance covers them. Check the opening year of the asset.`,
          'D.assets',
        ),
      );
    }
    if (pool.gapAssets.length > 0) {
      issues.push(
        issue(
          '973.partD.poolGap',
          `The books are read from ${startDate}, but ${pool.gapAssets.map(asset => `"${asset.description}" (developed from ${asset.developmentStartDate})`).join(', ')} ${pool.gapAssets.length === 1 ? 'has' : 'have'} no opening balance to cover the years before that: the R&D of the gap is missing. Give the asset an opening balance as of the same year as the other pooled assets.`,
          'D.assets',
        ),
      );
    }
    if (totalRd === null || totalRd <= 0) {
      issues.push(
        issue(
          '973.partD.notComputed',
          `Part D was not computed: the R&D counted from ${startDate ?? 'the development start'} through ${input.taxYear} totals ${totalRd ?? 0}, not above 0, so the nexus ratio is undefined.`,
          PART_D_RATIO_CELL,
        ),
      );
    }

    // the books check: the lines counted against the GAAP R&D of the same years
    const startYear = Number((startDate ?? '').slice(0, 4));
    const gaap = input.gaapRndByYear;
    if (gaap !== undefined && Number.isInteger(startYear) && startYear <= input.taxYear) {
      const years = Array.from({ length: input.taxYear - startYear + 1 }, (_, i) => startYear + i);
      const perYear = years.map(year => gaap[year] ?? null);
      if (perYear.every(value => value !== null)) {
        const gaapTotal = (perYear as number[]).reduce((sum, value) => sum + value, 0);
        const counted = roundCents(classified.reduce((sum, entry) => sum + entry.line.amount, 0));
        const difference = roundCents(counted - gaapTotal);
        if (Math.abs(difference) > TOLERANCE) {
          const midYear = startDate !== null && !startDate.endsWith('-01-01');
          issues.push(
            issue(
              '973.partD.booksMismatch',
              `The R&D lines Part D counts from ${startDate} through ${input.taxYear} (${counted}) differ from the GAAP R&D of ${startYear} to ${input.taxYear} (${roundCents(gaapTotal)}) by ${difference}.${midYear ? ` R&D of ${startYear} before ${startDate} is left out by design, so part of the difference may be that.` : ''} Check that every R&D record has an R&D tax category and the counterparty is right.`,
              partDCellId(26, 'totalQualifying'),
            ),
          );
        }
      }
    }

    if (qualifyingRd !== null && totalRd !== null && qualifyingRd > totalRd + 0.5) {
      issues.push(
        issue(
          '973.partD.qualifyingAboveTotal',
          `Total qualifying R&D (${qualifyingRd}) is above total R&D (${totalRd}).`,
          partDCellId(25, 'totalQualifying'),
        ),
      );
    }
    const rowsQualifying = [
      get(partDCellId(25, 'totalQualifying')),
      get(partDCellId(26, 'totalQualifying')),
    ];
    if (
      rowsQualifying[0] !== null &&
      rowsQualifying[1] !== null &&
      Math.abs(rowsQualifying[0] - rowsQualifying[1]) > 0.5
    ) {
      issues.push(
        issue(
          '973.partD.qualifyingRowsDiffer',
          `Row 25 total qualifying R&D (${rowsQualifying[0]}) differs from the qualifying total of row 26 (${rowsQualifying[1]}): both are the qualifying columns of rows 20 to 24 plus the opening balance, so an override of one of them was not matched in the other. The ratio uses row 25 over row 26.`,
          partDCellId(25, 'totalQualifying'),
        ),
      );
    }
    const negative = cells.filter(
      cell =>
        typeof cell.value === 'number' &&
        cell.value < 0 &&
        /^D\.r2[0-4]\.(israel|abroad)(Non)?Qualifying$/.test(cell.id),
    );
    if (negative.length > 0) {
      issues.push(
        issue(
          '973.partD.negativeCell',
          `${negative.length === 1 ? 'A cell' : `${negative.length} cells`} of rows 20 to 24 ${negative.length === 1 ? 'is' : 'are'} negative (${negative.map(cell => cell.id).join(', ')}): credits to an R&D category outweigh the expenses in ${negative.length === 1 ? 'it' : 'them'}. Classify a refund like the expense it reverses, or override the cell.`,
          negative[0]!.id,
        ),
      );
    }
    const countedKeys = new Set(
      classified.map(entry => `${entry.line.chargeId}\u0000${entry.line.taxCategoryId}`),
    );
    // an entry that sets nothing is a reset to the computed values: nothing to match
    const unmatched = (input.classificationOverrides ?? []).filter(
      entry =>
        (entry.row != null || entry.location != null || entry.qualifying != null) &&
        !countedKeys.has(`${entry.chargeId}\u0000${entry.taxCategoryId}`),
    );
    if (unmatched.length > 0) {
      issues.push(
        issue(
          '973.partD.unmatchedOverride',
          `${unmatched.length} classification ${unmatched.length === 1 ? 'override matches' : 'overrides match'} no R&D line counted from ${startDate} through ${input.taxYear} (charge ${unmatched
            .slice(0, 3)
            .map(entry => entry.chargeId)
            .join(
              ', ',
            )}${unmatched.length > 3 ? ', …' : ''}); ${unmatched.length === 1 ? 'it has' : 'they have'} no effect.`,
          'partD.rndClassificationOverrides',
        ),
      );
    }
    const directRelated = classified.filter(
      entry =>
        entry.row === 20 &&
        (entry.counterparty?.relation ?? null) !== null &&
        // an explicit role is the person's statement: no second guess
        (entry.counterparty?.rndRole ?? null) === null,
    );
    if (directRelated.length > 0) {
      const amount = roundHalfAwayFromZero(
        directRelated.reduce((sum, entry) => sum + entry.line.amount, 0),
      );
      issues.push(
        issue(
          '973.partD.directRelated',
          `Row 20 (direct R&D) holds ${amount} paid to ${[...new Set(directRelated.map(entry => entry.counterparty?.name ?? entry.line.counterpartyId))].join(', ')}, which ${directRelated.length === 1 ? 'has' : 'have'} a relation to the owner. If the business is a subcontractor, set its R&D role to SUBCONTRACTOR (related: row 22); if the relation is wrong, clear it.`,
          partDCellId(20, 'totalQualifying'),
        ),
      );
    }
    if (nexusRatio !== null && nexusRatio < 1 - 1e-9) {
      issues.push(
        issue(
          '973.partD.ratioBelowOne',
          `The nexus ratio is ${Math.round(nexusRatio * 10_000) / 100}%: part of the technological income is not preferred.`,
          PART_D_RATIO_CELL,
        ),
      );
    }
    const bySetting = classified.filter(entry => entry.decidedBySetting);
    if (bySetting.length > 0) {
      const amount = roundHalfAwayFromZero(
        bySetting.reduce((sum, entry) => sum + entry.line.amount, 0),
      );
      issues.push(
        issue(
          '973.partD.unrelatedAbroadAssumed',
          `R&D of unrelated parties abroad (${amount}) is treated as ${unrelatedAbroadQualifying ? 'qualifying' : 'non-qualifying'}, by the profile setting unrelatedAbroadQualifying.`,
          'partD.unrelatedAbroadQualifying',
        ),
      );
    }
    const byCategory = classified.filter(entry => entry.decidedByCategory);
    if (byCategory.length > 0) {
      const amount = roundHalfAwayFromZero(
        byCategory.reduce((sum, entry) => sum + entry.line.amount, 0),
      );
      issues.push(
        issue(
          '973.partD.foreignCategoryAbroad',
          `R&D of ${amount} is taken as performed abroad because it is booked on the foreign development tax category, although the country of its counterparty is Israel or not set. Set the counterparty's role, or override the place, if that is wrong.`,
          'D.assets',
        ),
      );
    }
    const byTools = classified.filter(entry => entry.decidedByTools);
    const byToolsAmount = roundHalfAwayFromZero(
      byTools.reduce((sum, entry) => sum + entry.line.amount, 0),
    );
    const overSubcontractor = classified.filter(entry => entry.toolsOverSubcontractor);
    if (overSubcontractor.length > 0) {
      const amount = roundHalfAwayFromZero(
        overSubcontractor.reduce((sum, entry) => sum + entry.line.amount, 0),
      );
      issues.push(
        issue(
          '973.partD.toolsSubcontractorCategory',
          `R&D of ${amount} that the books mark as subcontractor work (sort code 924 or the foreign development tax category) was moved to the enterprise's own R&D in Israel (row 20), because the profile lists its tax category (${[...new Set(overSubcontractor.map(entry => entry.line.taxCategoryName ?? entry.line.taxCategoryId))].join(', ')}) as R&D tools used in Israel. Check that the category holds tools and not the work of subcontractors; if it holds both, take it off the list and override the charges of the tools.`,
          'partD.toolsInIsraelTaxCategoryIds',
        ),
      );
    }
    // a listed category no line of the period can be tools of: a mistyped or deleted category, one
    // that is not R&D or of another business, or one that holds salaries only
    const toolCandidates = new Set(
      classified
        .filter(entry => !SALARY_SORT_CODES.includes(entry.line.sortCode))
        .map(entry => entry.line.taxCategoryId),
    );
    const unmatchedTools = [...toolsInIsraelTaxCategoryIds].filter(id => !toolCandidates.has(id));
    if (unmatchedTools.length > 0) {
      issues.push(
        issue(
          '973.partD.unmatchedToolsCategory',
          `Tax categories the profile lists as R&D tools used in Israel have no R&D line other than salaries counted from ${startDate} through ${input.taxYear}, so listing them has no effect (${unmatchedTools.length} in all, the first: ${unmatchedTools.slice(0, 3).join(', ')}).`,
          'partD.toolsInIsraelTaxCategoryIds',
        ),
      );
    }
    if (byTools.length > 0 && byToolsAmount !== 0) {
      const amount = byToolsAmount;
      issues.push(
        issue(
          '973.partD.toolsInIsrael',
          `R&D of ${amount} is taken as the enterprise's own R&D in Israel (row 20), although its vendor is abroad or its sort code is that of subcontractors, because it is booked on a tax category the profile lists as R&D tools used in Israel (toolsInIsraelTaxCategoryIds). The list in force for ${input.taxYear} applies to all the R&D this report counts, the purchases of earlier years included. Override the place of a charge whose tools were used abroad.`,
          partDCellId(20, 'israelQualifying'),
        ),
      );
    }
    const loaned = classified.filter(entry => entry.row === 24);
    if (loaned.length > 0) {
      const amount = roundHalfAwayFromZero(
        loaned.reduce((sum, entry) => sum + entry.line.amount, 0),
      );
      issues.push(
        issue(
          '973.partD.loanedEmployer',
          `Row 24 holds ${amount} paid to loaned-employer counterparties at its full amount: the cost is the higher of 65% of the amount paid to the lending employer and the worker salary cost. Check it, or override the row.`,
          partDCellId(24, 'totalQualifying'),
        ),
      );
    }
    if (pool.openingTotal > 0 || pool.openingQualifying > 0) {
      issues.push(
        issue(
          '973.partD.openingAssumedIsrael',
          'The opening balance has no place of activity: its qualifying and non-qualifying R&D were put in the Israel columns of rows 25 and 26.',
          'D.assets',
        ),
      );
    }
  } else {
    issues.push(issue('973.partD.notComputed', `Part D was not computed: ${problem}`, 'D.assets'));
  }

  // the classification table
  const rows = new Map<string, PartDClassificationRow>();
  for (const entry of classified) {
    const { line, counterparty } = entry;
    const key = [
      line.counterpartyId ?? '-',
      line.taxCategoryId,
      entry.row,
      entry.location,
      entry.qualifying,
      entry.source,
      entry.overrideYear ?? '-',
    ].join(':');
    const found = rows.get(key);
    if (found) {
      found.amount += line.amount;
      if (!found.chargeIds.includes(line.chargeId)) {
        found.chargeIds.push(line.chargeId);
      }
    } else {
      rows.set(key, {
        id: key,
        counterpartyId: line.counterpartyId,
        counterpartyName: counterparty?.name ?? null,
        taxCategoryId: line.taxCategoryId,
        taxCategoryName: line.taxCategoryName,
        sortCode: line.sortCode,
        amount: line.amount,
        row: entry.row,
        location: entry.location,
        qualifying: entry.qualifying,
        source: entry.source,
        chargeIds: [line.chargeId],
        overrideYear: entry.overrideYear,
      });
    }
  }
  const classification = [...rows.values()]
    .map(row => ({ ...row, amount: roundCents(row.amount), chargeIds: row.chargeIds.toSorted() }))
    .toSorted(
      (a, b) =>
        a.row - b.row ||
        (a.counterpartyName ?? '').localeCompare(b.counterpartyName ?? '') ||
        (a.taxCategoryName ?? '').localeCompare(b.taxCategoryName ?? '') ||
        a.id.localeCompare(b.id),
    );

  return {
    applicable,
    cells,
    nexusRatio,
    qualifyingRd,
    totalRd,
    classification,
    startDate,
    issues,
  };
}
