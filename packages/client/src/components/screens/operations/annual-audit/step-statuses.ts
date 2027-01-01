import { AnnualAuditStepStatus } from '../../../../gql/schema-types.js';
import type { AnnualAuditQuery } from '../../../../relay/__generated__/AnnualAuditQuery.graphql.js';
import type { StepStatus } from './step-base.js';

/**
 * The saved steps of the audited year. One short list, read once by the page's query: every step
 * finds its own row in it, and a save updates that row in the store (`fileStepStatus`).
 */
export type SavedSteps = AnnualAuditQuery['response']['annualAuditStepStatuses'];

export function gqlStatusToStepStatus(status: AnnualAuditStepStatus): StepStatus {
  switch (status) {
    case AnnualAuditStepStatus.Completed:
      return 'completed';
    case AnnualAuditStepStatus.InProgress:
      return 'in-progress';
    case AnnualAuditStepStatus.Blocked:
      return 'blocked';
    default:
      return 'pending';
  }
}

export type SavedStep = {
  /** The status someone saved for the step, which stands over the one the step works out itself */
  status: StepStatus | undefined;
  /** What the approval form starts from */
  approval: { initialStatus: AnnualAuditStepStatus | undefined; initialNotes: string | null };
};

/** What is saved for a step; a step nobody saved has no row. */
export function savedStep(steps: SavedSteps | undefined, stepId: string): SavedStep {
  const row = steps?.find(step => step.stepId === stepId);
  const status = row?.status as AnnualAuditStepStatus | undefined;
  return {
    status: status && gqlStatusToStepStatus(status),
    approval: { initialStatus: status, initialNotes: row?.notes ?? null },
  };
}
