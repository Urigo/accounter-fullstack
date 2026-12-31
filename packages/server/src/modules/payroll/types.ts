import type { InvitationPayload } from '../../__generated__/types.js';
import type {
  PayrollTotalsValue,
  WorkerDiff,
  WorkersOfMonth,
} from './helpers/payroll-calculation.helper.js';
import type { AuditFinding, PayslipResult, YtdState } from './helpers/payroll-engine.js';
import type { SkippedRunFile } from './helpers/payroll-forms.js';
import type {
  PensionDepositTotals,
  PensionMonthDeposit,
} from './helpers/pension-overview.helper.js';
import type { Reconciliation, ReconciliationLine } from './helpers/reconciliation.helper.js';
import type {
  FundAccountRow,
  TaxProfileRow,
  TermsRow,
} from './providers/employee-facts.provider.js';
import type { LeaveDayRow } from './providers/leave-days.provider.js';
import type { MonthInputsRow } from './providers/month-inputs.provider.js';
import type { PayrollEmployerSettingsRow } from './providers/payroll-employer-settings.provider.js';
import type {
  PayrollRunFileRow,
  PayrollRunRow,
  StoredRunComment,
} from './providers/payroll-runs.provider.js';
import type {
  OpenEmployeeExpense,
  SalaryReimbursementRow,
} from './providers/salary-reimbursements.provider.js';
import type { WorkerRow } from './providers/workers.provider.js';

export type * from './__generated__/types.js';
export type * from './__generated__/workers.types.js';
export type * from './__generated__/employee-facts.types.js';
export type * from './__generated__/month-inputs.types.js';
export type * from './__generated__/leave-days.types.js';
export type * from './__generated__/payroll-runs.types.js';
export type * from './__generated__/payroll-employer-settings.types.js';
export type * from './__generated__/salary-reimbursements.types.js';
export type { currency } from './__generated__/workers.types.js';
export type { Json, NumberOrString } from './__generated__/employee-facts.types.js';

/** GraphQL `Worker` parent: an `employees` row with its business name. */
export type WorkerProto = WorkerRow;
export type EmployeeTermsProto = TermsRow;
export type EmployeeFundAccountProto = FundAccountRow;
export type EmployeeTaxProfileProto = TaxProfileRow;
export type PayrollMonthInputsProto = MonthInputsRow;
export type PayrollLeaveDayProto = LeaveDayRow;
export type PayrollRunProto = PayrollRunRow;
export type PayrollRunFileProto = PayrollRunFileRow;
export type PayrollRunCommentProto = StoredRunComment;
export type PayrollReconciliationProto = Reconciliation;
export type PayrollReconciliationLineProto = ReconciliationLine;
export type PayrollWorkerDiffProto = WorkerDiff;
export type PayrollEarlierMonthProto = WorkersOfMonth;
export type PayrollTotalsProto = PayrollTotalsValue;
export type PayslipYtdProto = YtdState;

/** GraphQL `PayrollEmployerSettings` parent: the row, or null fields for an owner without one. */
export type PayrollEmployerSettingsProto = PayrollEmployerSettingsRow;

export interface PayrollRunFilesResultProto {
  files: PayrollRunFileRow[];
  skipped: SkippedRunFile[];
}

/** GraphQL `Payslip` parent: a stored payslip, or a preview one (`runId` null). */
export interface PayslipProto {
  id: string;
  runId: string | null;
  result: PayslipResult;
}

export interface PayrollSkippedWorkerProto {
  workerId: string;
  reason: string;
}

/** GraphQL `PayrollPreview` parent. */
export interface PayrollPreviewProto {
  ownerId: string;
  month: string;
  rulesVersion: string;
  payslips: PayslipProto[];
  totals: PayrollTotalsValue;
  skippedWorkers: PayrollSkippedWorkerProto[];
  missingMonths: PayrollEarlierMonthProto[];
  lateMonths: PayrollEarlierMonthProto[];
  unapprovedInputs: MonthInputsRow[];
  unreportedWorkerIds: string[];
  previousMonthDiff: WorkerDiff[];
}

export interface PensionOverviewWorkerProto {
  workerId: string;
  pensionAccount: FundAccountRow | null;
  trainingFundAccount: FundAccountRow | null;
  months: PensionMonthDeposit[];
  totals: PensionDepositTotals;
  missingMonths: string[];
}

export interface PensionOverviewProto {
  ownerId: string;
  year: number;
  workers: PensionOverviewWorkerProto[];
  totals: PensionDepositTotals;
}

export interface PayrollAuditFindingProto extends AuditFinding {
  id: string;
}

export interface PayrollAuditProto {
  ownerId: string;
  fromMonth: string;
  toMonth: string;
  rulesVersion: string;
  checkedMonths: string[];
  uncheckedMonths: string[];
  findings: PayrollAuditFindingProto[];
}

export interface PayrollFormFileProto {
  id: string;
  fileName: string;
  mimeType: string;
  encodedContent: string;
}

/** GraphQL `MyPayroll` parent: the caller's own worker. */
export interface MyPayrollProto {
  worker: WorkerRow;
}

export interface InviteEmployeePayloadProto {
  worker: WorkerRow;
  invitation: InvitationPayload;
}

export interface WorkerSelfServicePayloadProto {
  worker: WorkerRow;
  invitation: InvitationPayload | null;
}

/** GraphQL `SalaryReimbursement` parent: a `salary_reimbursements` row. */
export type SalaryReimbursementProto = SalaryReimbursementRow;
/** GraphQL `SalaryReimbursementSuggestion` parent: an expense charge still owing an employee. */
export type SalaryReimbursementSuggestionProto = OpenEmployeeExpense;
