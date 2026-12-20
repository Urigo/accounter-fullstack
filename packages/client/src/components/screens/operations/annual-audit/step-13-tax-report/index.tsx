import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { AlertCircle, ExternalLink } from 'lucide-react';
import { useQuery } from 'urql';
import {
  AnnualAuditStepStatus,
  AnnualAuditTaxPayableRollForwardDocument,
} from '../../../../../gql/graphql.js';
import { t } from '../../../../../i18n/index.js';
import { ROUTES } from '../../../../../router/routes.js';
import { AccounterBarSpinner } from '../../../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../../../ui/alert.js';
import { Button } from '../../../../ui/button.js';
import { Collapsible, CollapsibleContent } from '../../../../ui/collapsible.js';
import { ApprovalControl, gqlStatusToStepStatus } from '../approval-control.js';
import { BaseStepCard, type BaseStepProps, type StepStatus } from '../step-base.js';
import { TaxPayableRollForward } from './tax-payable-roll-forward.js';

interface Step13Props extends BaseStepProps {
  year: number;
  adminBusinessId?: string;
}

/**
 * The step's status: done when the roll-forward checks pass, or when the accountant marked it
 * completed with a note that explains the override. Any other saved status is shown as saved.
 */
export function step13Status({
  adminBusinessId,
  fetching,
  checksPassed,
  savedStatus,
  savedNotes,
}: {
  adminBusinessId?: string;
  fetching: boolean;
  checksPassed: boolean | undefined;
  savedStatus: AnnualAuditStepStatus | undefined;
  savedNotes: string | null | undefined;
}): StepStatus {
  if (!adminBusinessId) return 'blocked';
  if (fetching) return 'loading';
  if (checksPassed) return 'completed';
  if (savedStatus === AnnualAuditStepStatus.Completed) {
    return savedNotes?.trim() ? 'completed' : 'in-progress';
  }
  if (savedStatus) return gqlStatusToStepStatus(savedStatus);
  return checksPassed === false ? 'in-progress' : 'pending';
}

export function Step13TaxReport(props: Step13Props): ReactElement {
  const { adminBusinessId, id, onStatusChange, year, manualData, refetchManualData } = props;
  const [isExpanded, setIsExpanded] = useState(false);
  const taxReportHref = useMemo(() => ROUTES.REPORTS.TAX(year), [year]);

  const [{ data, fetching, error }, refetch] = useQuery({
    query: AnnualAuditTaxPayableRollForwardDocument,
    variables: { ownerId: adminBusinessId!, year },
    pause: !adminBusinessId,
  });
  const refresh = useCallback(() => refetch({ requestPolicy: 'network-only' }), [refetch]);

  const savedRecord = useMemo(
    () => (Array.isArray(manualData) ? manualData.find(record => record.stepId === id) : undefined),
    [manualData, id],
  );
  const [saved, setSaved] = useState<{ status?: AnnualAuditStepStatus; notes?: string | null }>({});
  useEffect(() => {
    setSaved({
      status: savedRecord?.status as AnnualAuditStepStatus | undefined,
      notes: savedRecord?.notes,
    });
  }, [savedRecord]);

  const rollForward = data?.annualAuditTaxPayableRollForward;
  const status = step13Status({
    adminBusinessId,
    fetching: fetching && !rollForward,
    checksPassed: rollForward?.checksPassed,
    savedStatus: saved.status,
    savedNotes: saved.notes,
  });

  useEffect(() => {
    onStatusChange?.(id, status);
  }, [status, onStatusChange, id]);

  return (
    <>
      <BaseStepCard
        {...props}
        status={status}
        description="Review the tax report, and roll the tax payable forward to its ledger balance"
        isExpanded={isExpanded}
        onToggleExpanded={() => setIsExpanded(!isExpanded)}
      />

      {adminBusinessId && (
        <Collapsible open={isExpanded}>
          <CollapsibleContent className="space-y-3 pb-4 pl-8 pt-2">
            <Button variant="outline" size="sm" asChild>
              <a href={taxReportHref} target="_blank" rel="noreferrer">
                <ExternalLink size={16} className="mr-1.5" />
                Open Tax Report
              </a>
            </Button>

            {fetching && !rollForward && <AccounterBarSpinner />}
            {error && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertTitle>The tax payable roll-forward could not be loaded</AlertTitle>
                <AlertDescription>{error.message}</AlertDescription>
              </Alert>
            )}
            {rollForward && (
              <TaxPayableRollForward
                data={rollForward}
                ownerId={adminBusinessId}
                year={year}
                onChanged={refresh}
              />
            )}

            <ApprovalControl
              ownerId={adminBusinessId}
              year={year}
              stepId={id}
              initialStatus={savedRecord?.status as AnnualAuditStepStatus | undefined}
              initialNotes={savedRecord?.notes ?? null}
              notesRequiredForCompleted={rollForward ? !rollForward.checksPassed : true}
              onSaved={() => refetchManualData?.()}
            />
          </CollapsibleContent>
        </Collapsible>
      )}
    </>
  );
}
