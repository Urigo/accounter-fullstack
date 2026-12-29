import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useQuery } from 'urql';
import { AnnualAuditStepStatus, AnnualAuditStepStatusDocument } from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useSetAnnualAuditStepStatus } from './use-set-annual-audit-step-status.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query AnnualAuditStepStatus($ownerId: UUID!, $year: Int!) {
    annualAuditStepStatuses(ownerId: $ownerId, year: $year) {
      id
      stepId
      status
      notes
    }
  }
`;

export type AuditStepStatus = 'completed' | 'in-progress' | 'pending' | 'blocked' | 'loading';

interface UseAnnualAuditStepOptions {
  stepId: string;
  adminBusinessId?: string;
  year: number;
}

interface UseAnnualAuditStepResult {
  status: AuditStepStatus;
  saving: boolean;
  fetchingStatus: boolean;
  handleMarkDone: () => Promise<void>;
  handleUnmark: () => Promise<void>;
}

export function useAnnualAuditStep({
  stepId,
  adminBusinessId,
  year,
}: UseAnnualAuditStepOptions): UseAnnualAuditStepResult {
  const [status, setStatus] = useState<AuditStepStatus>('pending');
  const { fetching: saving, setStepStatus } = useSetAnnualAuditStepStatus();

  const [{ data: statusData, fetching: fetchingStatus }, refetchStatus] = useQuery({
    query: AnnualAuditStepStatusDocument,
    variables: { ownerId: adminBusinessId!, year },
    pause: !adminBusinessId,
  });

  const stepRecord = useMemo(
    () => statusData?.annualAuditStepStatuses.find(s => s.stepId === stepId),
    [statusData, stepId],
  );

  const storedNotes = stepRecord?.notes ?? null;

  useEffect(() => {
    if (!adminBusinessId) {
      setStatus('blocked');
    } else if (fetchingStatus || saving) {
      setStatus('loading');
    } else if (stepRecord?.status === AnnualAuditStepStatus.Completed) {
      setStatus('completed');
    } else {
      setStatus('pending');
    }
  }, [adminBusinessId, fetchingStatus, saving, stepRecord]);

  const saveStatus = useCallback(
    async (next: AnnualAuditStepStatus) => {
      if (!adminBusinessId) return;
      if (!statusData) {
        // The step was not read, so its note is not known, and the server erases a note that is
        // not sent: saving now could lose it
        toast.error(t('The step was not changed'), {
          description: t('Its saved status and note could not be read. Try again.'),
        });
        refetchStatus({ requestPolicy: 'network-only' });
        return;
      }
      const result = await setStepStatus({
        input: { ownerId: adminBusinessId, year, stepId, status: next, notes: storedNotes },
      });
      if (result) refetchStatus();
    },
    [adminBusinessId, year, stepId, statusData, storedNotes, setStepStatus, refetchStatus],
  );

  const handleMarkDone = useCallback(
    () => saveStatus(AnnualAuditStepStatus.Completed),
    [saveStatus],
  );
  const handleUnmark = useCallback(() => saveStatus(AnnualAuditStepStatus.Pending), [saveStatus]);

  return { status, saving, fetchingStatus, handleMarkDone, handleUnmark };
}
