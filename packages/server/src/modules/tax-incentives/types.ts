import type {
  BenefitedIntangibleAssetKind,
  DevelopmentArea,
  TaxIncentiveApprovalAuthority,
  TaxIncentiveApprovalStatus,
  TaxIncentiveRegimeType,
  TaxRulingConditionDirection,
  TaxRulingConditionKind,
} from '../../__generated__/types.js';
import type { TimelessDateString } from '../../shared/types/index.js';

export type * from './__generated__/types.js';
export type * from './__generated__/tax-incentives.types.js';
// both generated files declare it: name the one that wins
export type { NumberOrString, development_area } from './__generated__/tax-incentives.types.js';
export type * from './__generated__/benefited-intangible-assets.types.js';
export type * from './__generated__/tax-ruling-conditions.types.js';

export type {
  BenefitedIntangibleAssetKind,
  DevelopmentArea,
  TaxIncentiveApprovalAuthority,
  TaxIncentiveApprovalStatus,
  TaxIncentiveRegimeType,
  TaxRulingConditionDirection,
  TaxRulingConditionKind,
};

/**
 * GraphQL `TaxIncentiveRegime` parent: a `tax_incentive_regimes` row in camelCase. Also the input
 * of the pure helper `taxIncentivesForYear`.
 */
export interface TaxIncentiveRegimeProto {
  id: string;
  ownerId: string;
  regime: TaxIncentiveRegimeType;
  isIndustrial: boolean;
  developmentArea: DevelopmentArea | null;
  /** Percent (0-100) of a `DISTRIBUTED` enterprise's income attributed to area A; `null` otherwise. */
  areaAShare: number | null;
  fromYear: number;
  /** `null` = still in force. */
  toYear: number | null;
  electionYear: number | null;
  form908FiledOn: TimelessDateString | null;
  noticeDate: TimelessDateString | null;
  taxRulingReference: string | null;
  /** Form 973 field 3: whether an approval was received / requested / none; `null` = not recorded. */
  approvalStatus: TaxIncentiveApprovalStatus | null;
  /** Who granted a received approval; only with `approvalStatus` `RECEIVED`. */
  approvalAuthority: TaxIncentiveApprovalAuthority | null;
  /** Date of a received approval; only with `approvalStatus` `RECEIVED`. */
  approvalDate: TimelessDateString | null;
}

/** The approval of the enterprise as form 973 field 3 reports it. */
export interface TaxIncentiveApprovalProto {
  /**
   * `null` when the answer is open: a form 973 regime that could hold a better answer records no
   * status yet, and no `RECEIVED` one settles the field (see `deriveApproval`).
   */
  status: TaxIncentiveApprovalStatus | null;
  authority: TaxIncentiveApprovalAuthority | null;
  date: TimelessDateString | null;
}

/** What `taxIncentivesForYear` derives from an owner's regimes for one tax year. */
export interface TaxIncentivesDerivation {
  /** The regimes in force in the year, ordered by regime, then `fromYear`. */
  activeRegimes: TaxIncentiveRegimeProto[];
  /** An industrial preferred or special preferred enterprise is active: annual form 901a is due. */
  requiresForm901a: boolean;
  /**
   * Form 973 is due: a preferred, special preferred, preferred technology or special preferred
   * technology enterprise is active (footnote (1) of the form; it is not tied to `isIndustrial`).
   */
  requiresForm973: boolean;
  /** A preferred technology or special preferred technology enterprise is active. */
  technologyEnterprise: boolean;
  /**
   * Form 973 Part E baseline: the earliest `fromYear` among the rows of the four form 973 regimes
   * (preferred, special preferred, preferred technology, special preferred technology) that started
   * on or before the year, whether or not they are still active; `null` when there is none.
   */
  firstBenefitYear: number | null;
  /** The development area of the active regimes; `null` when none is active or none sets it. */
  developmentArea: DevelopmentArea | null;
  /**
   * The area A share (percent) of the regime `developmentArea` is read from (same precedence), set
   * only for a `DISTRIBUTED` area; `null` otherwise.
   */
  areaAShare: number | null;
  /**
   * The approval form 973 field 3 reports, read from the active form 973 regimes that record an
   * approval status: `RECEIVED` wins over `REQUESTED`, which wins over `NONE`; among regimes with
   * the same status, the first in regime order. `null` when none records a status.
   */
  approval: TaxIncentiveApprovalProto | null;
  /** Form 1214 field 849: any regime is active. */
  claimsCapitalInvestmentLawBenefits: boolean;
  /** Form 1214 field 850: a preferred or special preferred enterprise is active. */
  preferredEnterprise: boolean;
  /** Form 1214 field 852: the notice date of the active benefited enterprise, when it has one and it is not before the start of the tax year. */
  beneficiaryEnterpriseNoticeDate: TimelessDateString | null;
  /** Form 1214 code 018 (company type): 2 enterprise, or 5 / 6 for a legacy regime in its last / second-to-last benefit year; `null` when no regime is active. */
  companyTypeCode018: number | null;
  /** Form 1214 code 102 (benefit type); `null` when no regime says. */
  benefitTypeCode102: number | null;
  /** The lowest statutory rate (percent) among the active regimes; `null` when none has one. */
  statutoryTaxRate: number | null;
  /**
   * The distinct statutory rates (percent) of the active regimes, ascending. A `DISTRIBUTED`
   * regime contributes both its area A rate and its other-area rate.
   */
  statutoryTaxRates: number[];
}

/** GraphQL `TaxIncentivesForYear` parent. */
export interface TaxIncentivesForYearProto extends TaxIncentivesDerivation {
  ownerId: string;
  year: number;
}

/**
 * GraphQL `BenefitedIntangibleAsset` parent: a `benefited_intangible_assets` row in camelCase,
 * with the amounts as numbers and the dates as `YYYY-MM-DD` text. Form 973 Parts C and D read it.
 */
export interface BenefitedIntangibleAssetProto {
  id: string;
  ownerId: string;
  kind: BenefitedIntangibleAssetKind;
  description: string;
  /** Where Part D's cumulative R&D starts. */
  developmentStartDate: TimelessDateString;
  fromYear: number;
  /** `null` = still in force. */
  toYear: number | null;
  /** The regulation 5 product group (election) the asset belongs to; `null` = no election. */
  productGroup: string | null;
  /** NIS; 0 = no opening balance. */
  openingQualifyingRd: number;
  /** NIS; 0 = no opening balance. Not below `openingQualifyingRd`. */
  openingTotalRd: number;
  /** The opening balance covers R&D up to and including this year; `null` = no opening balance. */
  openingAsOfYear: number | null;
}
