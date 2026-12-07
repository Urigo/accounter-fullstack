import type { TimelessDateString } from '../../shared/types/index.js';

export type * from './__generated__/types.js';
export type {
  IGetLatestReport973PartEBaselineQuery,
  IGetReport973ProfilesByOwnerAndYearsQuery,
  IGetReport973ProfilesByOwnerAndYearsResult,
  IUpsertReport973ProfileQuery,
} from './__generated__/report-973-profile.types.js';

/** `group_figures`: the group-level figures of the tax year (field 6 and Part E rows 32 and 34). */
export interface Report973GroupFiguresData {
  /** Group revenue in NIS billions (field 6). */
  groupRevenueBillions?: number;
  /** Employees of the whole group, in Israel and abroad (Part E row 32, tax year). */
  groupEmployees?: number;
  /** Employer-cost salaries of the whole group (Part E row 34, tax year). */
  groupSalaries?: number;
}

/**
 * `part_e_baseline`: the Part E two-year-average baseline (the two years before the first benefit
 * year). `israelEmployees` and `israelSalaries` override a value computed from the books; the
 * group members are always inputs. A year without its own baseline inherits the latest earlier
 * one (`Report973ProfileProvider.getLatestPartEBaseline`).
 */
export interface Report973PartEBaselineData {
  israelEmployees?: number;
  groupEmployees?: number;
  israelSalaries?: number;
  groupSalaries?: number;
}

/**
 * `competitive_enterprise` (field 5). The two members are independent: the field is a choice, so
 * the report raises an issue when both are ticked.
 */
export interface Report973CompetitiveEnterpriseData {
  /** An indirect competitive enterprise, section 18A(c)(2). */
  indirect?: boolean;
  /** Replaces the "direct" answer derived from the form 901a competitiveness tests. */
  directOverride?: boolean;
}

/** `regulation_10` (field 7): meaningful only for tax years up to 2021. */
export interface Report973Regulation10Data {
  applied?: boolean;
}

/** `declaration`: the signer of the declaration. */
export interface Report973DeclarationData {
  signerName?: string;
  signerRole?: string;
  /** ISO date, YYYY-MM-DD. */
  signedOn?: TimelessDateString;
}

/** The Part E baseline in force for a year, and the year whose profile supplied it. */
export interface Report973EffectivePartEBaseline {
  values: Report973PartEBaselineData;
  sourceYear: number;
}

/** `part_f_inputs`: income attributed to production and marketing intangibles (Part F). */
export interface Report973PartFInputsData {
  productionAttribution?: number;
  marketingAttribution?: number;
}

/** One entry of `cell_overrides`: a value typed over a computed cell of the form. */
export interface Report973CellOverrideData {
  cellId: string;
  value: number | string;
}

/**
 * GraphQL `Report973Profile` parent: the stored profile of an owner and year (empty blocks when
 * no row exists). `{}` means "not set" for every object block.
 */
export interface Report973ProfileProto {
  ownerId: string;
  year: number;
  groupFigures: Report973GroupFiguresData;
  partEBaseline: Report973PartEBaselineData;
  competitiveEnterprise: Report973CompetitiveEnterpriseData;
  regulation10: Report973Regulation10Data;
  declaration: Report973DeclarationData;
  partFInputs: Report973PartFInputsData;
  cellOverrides: Report973CellOverrideData[];
  /** `null` when no row is stored yet. */
  updatedAt: Date | null;
}
