import { useCallback } from 'react';
import { AnnualAuditStepStatus } from '../../../../gql/schema-types.js';
import { useSetAnnualAuditStepStatus } from '../../../../hooks/use-set-annual-audit-step-status.js';
import type { StepStatus } from './step-base.js';
import { savedStep, type SavedSteps } from './step-statuses.js';

interface UseAnnualAuditStepOptions {
  stepId: string;
  adminBusinessId?: string;
  year: number;
  /** The saved steps of the year; a save updates them */
  savedSteps: SavedSteps | undefined;
}

interface UseAnnualAuditStepResult {
  status: StepStatus;
  saving: boolean;
  handleMarkDone: () => Promise<void>;
  handleUnmark: () => Promise<void>;
}

/** A step someone marks as done by hand: its saved status, and saving it. */
export function useAnnualAuditStep({
  stepId,
  adminBusinessId,
  year,
  savedSteps,
}: UseAnnualAuditStepOptions): UseAnnualAuditStepResult {
  const { fetching: saving, setStepStatus } = useSetAnnualAuditStepStatus();
  const isDone = savedStep(savedSteps, stepId).status === 'completed';

  const save = useCallback(
    async (status: AnnualAuditStepStatus) => {
      // The server erases a note that is not sent, so nothing is saved while the note is not known.
      // The page shows no step then.
      if (adminBusinessId && savedSteps) {
        const notes = savedStep(savedSteps, stepId).approval.initialNotes;
        await setStepStatus({ input: { ownerId: adminBusinessId, year, stepId, status, notes } });
      }
    },
    [adminBusinessId, year, stepId, savedSteps, setStepStatus],
  );
  const handleMarkDone = useCallback(() => save(AnnualAuditStepStatus.Completed), [save]);
  const handleUnmark = useCallback(() => save(AnnualAuditStepStatus.Pending), [save]);

  let status: StepStatus = isDone ? 'completed' : 'pending';
  if (!adminBusinessId) {
    status = 'blocked';
  } else if (saving) {
    status = 'loading';
  }
  return { status, saving, handleMarkDone, handleUnmark };
}
