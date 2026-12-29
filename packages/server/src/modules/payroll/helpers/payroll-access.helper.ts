import { GraphQLError } from 'graphql';
import { roleForReading } from '../../../shared/helpers/read-only-role.js';

/**
 * Who may do what in payroll. These checks run in the providers on top of the schema directives
 * and do not rely on row-level security: RLS isolates businesses, but inside a business every
 * member (an employee too) reads under the same tenant, so separating one employee from another is
 * the application's job.
 *
 * - `business_owner`: everything.
 * - `accountant` (the payroll provider who reviews): reads everything, comments on and approves
 *   runs, and attaches a month's payroll to the salary charge that paid it. Changes nothing else.
 * - a read-only member (`demo_viewer`): reads what the accountant reads (`canReadPayroll`), and is
 *   not a reviewer (`canReviewPayroll`): it comments on nothing, approves nothing, attaches nothing.
 * - `employee` (and any other member): only their own worker record, through self-service.
 *
 * An AI agent has the role of the user it works for, but never moves a payroll run: those
 * mutations are not marked `@agent`, and `canAttachPayroll` refuses it.
 */
export interface PayrollCaller {
  /** the caller's local user id in this business; null for an API key */
  userId: string | null;
  roleId: string;
  businessId: string;
  /** an AI agent sent the request on the user's behalf (it carries `X-Agent-Client`) */
  isAgent?: boolean;
  /** the caller may only read, by credentials or role: what a read would store is left out */
  readOnly?: boolean;
}

export type PayrollFormKind = 'FORM_101' | 'FORM_106' | 'FORM_102' | 'FORM_126' | 'PAYSLIP';

/** Forms about one worker that the worker may download themselves. */
const SELF_SERVICE_FORMS: ReadonlySet<PayrollFormKind> = new Set([
  'FORM_101',
  'FORM_106',
  'PAYSLIP',
]);

/** Forms of the whole business: no worker is named. */
export const EMPLOYER_FORMS: ReadonlySet<PayrollFormKind> = new Set(['FORM_102', 'FORM_126']);

export function forbidden(message: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code: 'FORBIDDEN' } });
}

export function isOwner(caller: PayrollCaller): boolean {
  return caller.roleId === 'business_owner';
}

/**
 * Whether the caller acts on payroll as its owner or its accountant: commenting on a run,
 * approving it, attaching a run to a charge. For showing payroll, ask {@link canReadPayroll}.
 */
export function canReviewPayroll(caller: PayrollCaller): boolean {
  return caller.roleId === 'business_owner' || caller.roleId === 'accountant';
}

/**
 * Whether the caller may see the payroll of the whole business: a reviewer, or a read-only member,
 * who reads what the accountant reads. Only for checks in front of a read.
 */
export function canReadPayroll(caller: PayrollCaller): boolean {
  return canReviewPayroll({ ...caller, roleId: roleForReading(caller.roleId) });
}

/**
 * Whether the caller may attach a month's payroll to the salary charge that paid it, by generating
 * the ledger of that charge (`attachPayrollToCharge`): the business owner or its accountant, in
 * person. It finalizes the month, so an agent may not, and neither may credentials that only read.
 * `finalizePayrollRun`, which finalizes a run onto a charge that someone chooses, stays the owner's.
 */
export function canAttachPayroll(caller: PayrollCaller): boolean {
  return canReviewPayroll(caller) && !caller.isAgent && !caller.readOnly;
}

export function assertCanManagePayroll(caller: PayrollCaller): void {
  if (!isOwner(caller)) {
    throw forbidden('Only the business owner can change payroll');
  }
}

export function assertCanReviewPayroll(caller: PayrollCaller): void {
  if (!canReviewPayroll(caller)) {
    throw forbidden('Only the business owner or its accountant can see payroll');
  }
}

export function assertCanReadPayroll(caller: PayrollCaller): void {
  if (!canReadPayroll(caller)) {
    throw forbidden('Only the business owner or its accountant can see payroll');
  }
}

/** The worker row fields an ownership check reads. */
export interface WorkerOwnership {
  business_id: string;
  owner_id: string;
  user_id: string | null;
}

/** Whether `worker` is the caller's own worker record in the caller's business. */
export function isOwnWorker(caller: PayrollCaller, worker: WorkerOwnership): boolean {
  return (
    !!caller.userId && worker.owner_id === caller.businessId && worker.user_id === caller.userId
  );
}

/** Reading a worker: reviewers read every worker of the business, anyone else only their own. */
export function assertCanReadWorker(caller: PayrollCaller, worker: WorkerOwnership): void {
  if (worker.owner_id !== caller.businessId) {
    throw forbidden('This worker belongs to another business');
  }
  if (canReadPayroll(caller) || isOwnWorker(caller, worker)) {
    return;
  }
  throw forbidden('You can only see your own payroll');
}

/**
 * An employee entering their own days for a month: only their own record, and only while the
 * month's payroll is not finalized.
 */
export function assertCanSubmitOwnInputs(params: {
  caller: PayrollCaller;
  worker: WorkerOwnership | null;
  runStatus: string | null;
}): asserts params is { caller: PayrollCaller; worker: WorkerOwnership; runStatus: string | null } {
  const { caller, worker, runStatus } = params;
  if (!worker || !isOwnWorker(caller, worker)) {
    throw forbidden('Your user is not linked to a worker record in this business');
  }
  if (runStatus === 'FINALIZED') {
    throw new GraphQLError('The payroll of this month is already finalized', {
      extensions: { code: 'PAYROLL_MONTH_FINALIZED' },
    });
  }
}

/**
 * Downloading a form. Employer forms (102, 126) are for reviewers only; a worker's own forms
 * (101, 106, payslip) are open to that worker too.
 */
export function assertCanDownloadForm(params: {
  caller: PayrollCaller;
  form: PayrollFormKind;
  worker: WorkerOwnership | null;
}): void {
  const { caller, form, worker } = params;
  if (EMPLOYER_FORMS.has(form)) {
    assertCanReadPayroll(caller);
    return;
  }
  if (!worker) {
    throw new GraphQLError(`${form} needs a worker`, { extensions: { code: 'BAD_USER_INPUT' } });
  }
  if (canReadPayroll(caller) && worker.owner_id === caller.businessId) {
    return;
  }
  if (SELF_SERVICE_FORMS.has(form) && isOwnWorker(caller, worker)) {
    return;
  }
  throw forbidden('You can only download your own forms');
}

/** Moving a run between statuses: who may do it, and from which status. */
export function assertRunTransition(params: {
  caller: PayrollCaller;
  from: string;
  to: 'IN_REVIEW' | 'APPROVED' | 'FINALIZED';
}): void {
  const { caller, from, to } = params;
  if (from === 'FINALIZED') {
    throw new GraphQLError('The payroll run is already finalized', {
      extensions: { code: 'PAYROLL_MONTH_FINALIZED' },
    });
  }
  switch (to) {
    case 'IN_REVIEW':
      assertCanManagePayroll(caller);
      if (from !== 'DRAFT') {
        throw invalidTransition(from, to);
      }
      return;
    case 'APPROVED':
      assertCanReviewPayroll(caller);
      if (from !== 'DRAFT' && from !== 'IN_REVIEW') {
        throw invalidTransition(from, to);
      }
      return;
    case 'FINALIZED':
      assertCanManagePayroll(caller);
      if (from !== 'APPROVED') {
        throw invalidTransition(from, to);
      }
      return;
  }
}

function invalidTransition(from: string, to: string): GraphQLError {
  return new GraphQLError(`A payroll run in status ${from} cannot move to ${to}`, {
    extensions: { code: 'PAYROLL_RUN_INVALID_STATUS' },
  });
}
