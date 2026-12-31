import type { TimelessDateString } from '../../shared/types/index.js';

export type * from './__generated__/types.js';
export type {
  IGetLatestReport973PartEBaselineQuery,
  IGetReport973PartDProfilesUpToYearQuery,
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

/** One capitalised knowledge acquisition of `part_d_inputs` (Part D row 21). */
export interface Report973KnowledgeAcquisitionData {
  description?: string;
  /** NIS, not negative. */
  amount: number;
  /** The year of the acquisition: counted only when inside the period Part D counts. */
  year: number;
  location: 'ISRAEL' | 'ABROAD';
  /** Whether regulation 4 or 7 makes the amount qualifying. */
  qualifying: boolean;
}

/**
 * `part_d_inputs`: the Part D settings and the acquisitions that are not in the R&D ledger. Each
 * member is inherited on its own: a year that leaves a member out (the key is missing) uses the
 * latest earlier year that has it. `{}` therefore inherits everything.
 */
export interface Report973PartDInputsData {
  /** Whether R&D by an unrelated party abroad is qualifying; unset = inherit, else true. */
  unrelatedAbroadQualifying?: boolean;
  /**
   * The whole list in force from this year on. A stored `[]` means "none from this year on"; a
   * missing key means "inherit".
   */
  knowledgeAcquisitions?: Report973KnowledgeAcquisitionData[];
  /**
   * The tax categories of R&D tools used in Israel: their lines are the enterprise's own R&D in
   * Israel (row 20) whatever the vendor's country. The whole list in force from this year on: a
   * stored `[]` means "none from this year on"; a missing key means "inherit".
   */
  toolsInIsraelTaxCategoryIds?: string[];
}

/** One entry of `rnd_classification_overrides`, keyed by `(chargeId, taxCategoryId)`. */
export interface Report973RndClassificationOverrideData {
  chargeId: string;
  taxCategoryId: string;
  /** 20 to 24. */
  row?: number;
  location?: 'ISRAEL' | 'ABROAD';
  qualifying?: boolean;
}

/** An override in force for a year, with the profile year it was saved on. */
export type Report973EffectiveRndClassificationOverride = Report973RndClassificationOverrideData & {
  year: number;
};

/**
 * The Part D profile in force for a tax year (cumulative, like the Part E baseline): each Part D
 * input member from the latest profile up to the year that has it, and the classification
 * overrides of every profile up to the year, merged per `(chargeId, taxCategoryId)` with the
 * latest year's entry replacing an earlier one as a whole.
 */
export interface Report973EffectivePartDProfile {
  /** The inputs in force; a member nothing stored up to the year has is left out. */
  partDInputs: Report973PartDInputsData;
  /** The year whose profile supplied `unrelatedAbroadQualifying`; `null` when none has it. */
  unrelatedAbroadQualifyingYear: number | null;
  /** The year whose profile supplied `knowledgeAcquisitions`; `null` when none has the key. */
  knowledgeAcquisitionsYear: number | null;
  /** The year whose profile supplied `toolsInIsraelTaxCategoryIds`; `null` when none has the key. */
  toolsInIsraelTaxCategoryIdsYear: number | null;
  rndClassificationOverrides: Report973EffectiveRndClassificationOverride[];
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
  partDInputs: Report973PartDInputsData;
  rndClassificationOverrides: Report973RndClassificationOverrideData[];
  /** `null` when no row is stored yet. */
  updatedAt: Date | null;
}
