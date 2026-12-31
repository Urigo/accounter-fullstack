import type { OpeningBalanceDifference } from './helpers/opening-balance-check.helper.js';
import type { SetupCheckItem } from './helpers/setup-checks.helper.js';
import type { OpeningBalanceCheckResult } from './providers/opening-balance-check.provider.js';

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

/** GraphQL `AnnualAuditOpeningBalanceCheck` parent. */
export type AnnualAuditOpeningBalanceCheckProto = OpeningBalanceCheckResult;

/** GraphQL `AnnualAuditOpeningBalanceDifference` parent: a difference with its check's keys. */
export type AnnualAuditOpeningBalanceDifferenceProto = OpeningBalanceDifference & {
  ownerId: string;
  year: number;
};
