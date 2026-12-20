import type { Currency } from '../../shared/enums.js';
import type { TimelessDateString } from '../../shared/types/index.js';
import type {
  AccrualAccountBalance,
  CutoffBill,
  CutoffBillDocument,
  CutoffSettings,
  CutoffShareChoice,
  CutoffStatus,
  CutoffSwingReview,
} from './helpers/cutoff.helper.js';
import type { AmbiguousPeriod, ServicePeriod } from './helpers/service-period.helper.js';
import type { SetupCheckItem } from './helpers/setup-checks.helper.js';

export type * from './__generated__/types.js';
export type * from './__generated__/annual-audit.types.js';

export type AnnualAuditStepStatus = 'COMPLETED' | 'IN_PROGRESS' | 'PENDING' | 'BLOCKED';
export type AnnualAuditReportType = 'BALANCE_SHEET' | 'PROFIT_AND_LOSS';
export type AnnualAuditOpeningBalanceUserType = 'NEW' | 'MIGRATING' | 'CONTINUING' | 'ERROR';

export interface AnnualAuditOpeningBalanceStatusResult {
  id: string;
  userType: AnnualAuditOpeningBalanceUserType;
  balanceChargeId: string | null;
  derivedStatus: AnnualAuditStepStatus;
  errorMessage?: string | null;
}

export interface AnnualAuditStepStatusResult {
  id: string;
  ownerId: string;
  year: number;
  stepId: string;
  status: AnnualAuditStepStatus;
  notes?: string | null;
  evidence?: string | null;
  updatedAt: Date;
  completedAt?: Date | null;
}

export interface SetAnnualAuditStepStatusInput {
  ownerId: string;
  year: number;
  stepId: string;
  status: AnnualAuditStepStatus;
  notes?: string | null;
}

export interface SetAnnualAuditStep09StatusInput {
  ownerId: string;
  year: number;
  templateName: string;
  /** Omitted = lock the template for both reports */
  reportType?: AnnualAuditReportType | null;
}

export interface SetAnnualAuditWorkingTemplateInput {
  ownerId: string;
  year: number;
  /** null clears the working template */
  templateName?: string | null;
  /** Omitted = both reports */
  reportType?: AnnualAuditReportType | null;
}

/** GraphQL `AnnualAuditSetupCheck` parent: a check with the owner and year it was made for. */
export type AnnualAuditSetupCheckProto = SetupCheckItem & { ownerId: string; year: number };

/** GraphQL `AnnualAuditSetupChecks` parent. */
export interface AnnualAuditSetupChecksProto {
  ownerId: string;
  year: number;
  status: Extract<AnnualAuditStepStatus, 'COMPLETED' | 'PENDING'>;
  items: AnnualAuditSetupCheckProto[];
}

/** GraphQL `AnnualAuditAccrualAccountBalance` parent. */
export type AnnualAuditAccrualAccountProto = AccrualAccountBalance & {
  ownerId: string;
  year: number;
  localCurrency: Currency;
  changeRatio: number | null;
  flagged: boolean;
  acknowledgement: CutoffSwingReview | null;
};

/** GraphQL `AnnualAuditCutoffBill` parent. */
export type AnnualAuditCutoffBillProto = CutoffBill & {
  ownerId: string;
  year: number;
  localCurrency: Currency;
  dismissal: { note: string; at: string; bulk: boolean } | null;
};

/** GraphQL `AnnualAuditCutoffBillDocument` parent. */
export type AnnualAuditCutoffBillDocumentProto = CutoffBillDocument & { year: number };

/** GraphQL `AnnualAuditCutoff` parent. */
export interface AnnualAuditCutoffProto {
  ownerId: string;
  year: number;
  settings: AnnualAuditCutoffSettingsProto;
  windowEnd: TimelessDateString;
  ledgerLock: TimelessDateString | null;
  closingYearLocked: boolean;
  status: CutoffStatus;
  localCurrency: Currency;
  accounts: AnnualAuditAccrualAccountProto[];
  bills: AnnualAuditCutoffBillProto[];
}

/** GraphQL `AnnualAuditAccrualChargeBalance` parent. */
export interface AnnualAuditAccrualChargeProto {
  ownerId: string;
  year: number;
  account: AccrualAccountBalance['role'];
  chargeId: string;
  closingAmount: number;
  priorAmount: number;
  localCurrency: Currency;
}

/** GraphQL `AnnualAuditCutoffSettings` parent. */
export type AnnualAuditCutoffSettingsProto = CutoffSettings & { ownerId: string };

/** GraphQL `AnnualAuditStatedPeriod` parent. */
export type AnnualAuditStatedPeriodProto = ServicePeriod & { year: number };

/** GraphQL `AnnualAuditAmbiguousPeriod` parent. */
export type AnnualAuditAmbiguousPeriodProto = AmbiguousPeriod & { year: number };

/** GraphQL `AnnualAuditCutoffShareChoice` parent. */
export type AnnualAuditCutoffShareChoiceProto = CutoffShareChoice & {
  year: number;
  netAmount: number;
  currency: string | null;
};
