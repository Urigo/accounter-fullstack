import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { AlertTriangle, Loader2, Settings } from 'lucide-react';
import { graphql } from 'react-relay';
import { Collapsible } from '@/components/ui/collapsible.js';
import { ChargeSortByField } from '../../../../../gql/schema-types.js';
import type { TimelessDateString } from '../../../../../helpers/index.js';
import { t } from '../../../../../i18n/index.js';
import type { Step02LedgerChangesQuery } from '../../../../../relay/__generated__/Step02LedgerChangesQuery.graphql.js';
import { useSectionQuery } from '../../../../../relay/section-query.js';
import { getLedgerValidationHref } from '../../../../charges-ledger-validation.js';
import { Badge } from '../../../../ui/badge.js';
import { CardContent } from '../../../../ui/card.js';
import { ApprovalControl } from '../approval-control.js';
import {
  BaseStepCard,
  type BaseStepProps,
  type StepAction,
  type StepStatus,
} from '../step-base.js';
import { StepDetails } from '../step-details.js';
import { savedStep } from '../step-statuses.js';

const ledgerChangesQuery = graphql`
  query Step02LedgerChangesQuery($filters: ChargeFilter) {
    chargesWithLedgerChanges(filters: $filters) {
      charge {
        id
      }
    }
  }
`;

interface Step02Props extends BaseStepProps {
  year: number;
  adminBusinessId?: string;
}

export function Step02LedgerChanges(props: Step02Props): ReactElement {
  const { year, adminBusinessId, onStatusChange, id } = props;
  const { status: savedStatus, approval } = savedStep(props.savedSteps, id);
  const [isDetailsExpanded, setIsDetailsExpanded] = useState(false);
  // The check generates the ledger of every charge of the year: a step with a saved status runs it
  // only when asked to
  const [isChecking, setIsChecking] = useState(!savedStatus);

  const [{ data, fetching, error }, refetch] = useSectionQuery<Step02LedgerChangesQuery>(
    ledgerChangesQuery,
    {
      filters: {
        byOwners: adminBusinessId ? [adminBusinessId] : [],
        fromAnyDate: `${year}-01-01` as TimelessDateString,
        toAnyDate: `${year}-12-31` as TimelessDateString,
      },
    },
    { pause: !adminBusinessId || !isChecking },
  );
  const check = useCallback(() => {
    setIsChecking(true);
    void refetch();
  }, [refetch]);

  // Null until checked
  const pendingChanges = data
    ? data.chargesWithLedgerChanges.filter(({ charge }) => !!charge?.id).length
    : null;
  const checkedStatus: StepStatus | undefined =
    pendingChanges === null ? undefined : pendingChanges === 0 ? 'completed' : 'in-progress';

  let finalStatus: StepStatus;
  if (savedStatus) {
    finalStatus = savedStatus;
  } else if (!adminBusinessId) {
    finalStatus = 'blocked';
  } else if (fetching) {
    finalStatus = 'loading';
  } else {
    finalStatus = checkedStatus ?? (error ? 'pending' : 'loading');
  }

  // Report status changes to parent
  useEffect(() => {
    onStatusChange?.(id, finalStatus);
  }, [finalStatus, onStatusChange, id]);

  const href = useMemo(() => {
    return getLedgerValidationHref({
      byOwners: adminBusinessId ? [adminBusinessId] : undefined,
      fromAnyDate: `${year}-01-01` as TimelessDateString,
      toAnyDate: `${year}-12-31` as TimelessDateString,
      sortBy: {
        field: ChargeSortByField.Date,
        asc: false,
      },
    });
  }, [adminBusinessId, year]);

  const actions = useMemo((): StepAction[] => {
    if (savedStatus || error) {
      return [
        { label: t('View Ledger Status'), href },
        { label: t('Revalidate'), onClick: check, disabled: fetching },
      ];
    }
    return [{ label: t('View Ledger Status'), href }];
  }, [savedStatus, error, href, check, fetching]);

  const statusMismatch = savedStatus && savedStatus !== checkedStatus;

  return (
    <BaseStepCard
      {...props}
      status={finalStatus}
      statusIndicator={
        fetching ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : statusMismatch ? (
          <Badge variant="outline" className="text-xs border-blue-200 text-blue-700">
            {t('Manual override')}
          </Badge>
        ) : undefined
      }
      icon={<Settings className="h-4 w-4" />}
      actions={actions}
      isExpanded={isDetailsExpanded}
      onToggleExpanded={() => setIsDetailsExpanded(prev => !prev)}
    >
      {pendingChanges !== 0 && !savedStatus && (
        <CardContent className="p-2 border-t">
          {fetching ? (
            <div className="flex items-center gap-2 p-2 bg-gray-50 rounded-lg border border-gray-200 animate-pulse">
              <Settings className="h-4 w-4 text-gray-400" />
              <div className="flex-1">
                <span className="text-sm text-gray-600 font-medium">
                  {t('Checking for pending ledger changes…')}
                </span>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 p-3 bg-red-50 rounded-lg border border-red-200">
              <AlertTriangle className="h-4 w-4 text-red-600" />
              <div className="flex-1">
                <span className="text-sm text-red-800 font-medium">
                  {pendingChanges === null
                    ? t('Trigger revalidation manually')
                    : pendingChanges > 1
                      ? t('{count} pending ledger changes detected', { count: pendingChanges })
                      : t('{count} pending ledger change detected', { count: pendingChanges })}
                </span>
                {/* <div className="text-xs text-red-600 mt-1">
                Last updated: {new Date(ledgerStatus.lastUpdate).toLocaleString()}
              </div> */}
              </div>
              <Badge variant="destructive" className="text-xs">
                {t('Action Required')}
              </Badge>
            </div>
          )}
        </CardContent>
      )}
      <Collapsible open={isDetailsExpanded}>
        <StepDetails open={isDetailsExpanded}>
          {adminBusinessId && (
            <div className="px-6 pb-4 pt-2 border-t">
              <ApprovalControl ownerId={adminBusinessId} year={year} stepId={id} {...approval} />
            </div>
          )}
        </StepDetails>
      </Collapsible>
    </BaseStepCard>
  );
}
