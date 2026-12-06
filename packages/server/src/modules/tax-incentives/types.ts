import type { DevelopmentArea, TaxIncentiveRegimeType } from '../../__generated__/types.js';
import type { TimelessDateString } from '../../shared/types/index.js';

export type * from './__generated__/types.js';
export type * from './__generated__/tax-incentives.types.js';

export type { DevelopmentArea, TaxIncentiveRegimeType };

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
  fromYear: number;
  /** `null` = still in force. */
  toYear: number | null;
  electionYear: number | null;
  form908FiledOn: TimelessDateString | null;
  noticeDate: TimelessDateString | null;
  taxRulingReference: string | null;
}

/** What `taxIncentivesForYear` derives from an owner's regimes for one tax year. */
export interface TaxIncentivesDerivation {
  /** The regimes in force in the year, ordered by regime, then `fromYear`. */
  activeRegimes: TaxIncentiveRegimeProto[];
  /** An industrial preferred or special preferred enterprise is active: annual form 901a is due. */
  requiresForm901a: boolean;
  /** The development area of the active regimes; `null` when none is active or none sets it. */
  developmentArea: DevelopmentArea | null;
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
  /** The distinct statutory rates (percent) of the active regimes, ascending. */
  statutoryTaxRates: number[];
}

/** GraphQL `TaxIncentivesForYear` parent. */
export interface TaxIncentivesForYearProto extends TaxIncentivesDerivation {
  ownerId: string;
  year: number;
}
