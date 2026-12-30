import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { AlertCircle, Eye, Loader2 } from 'lucide-react';
import { graphql } from 'react-relay';
import { ROUTES } from '@/router/routes.js';
import { AccountantStatus, ChargeSortByField } from '../../../../../gql/schema-types.js';
import type { TimelessDateString } from '../../../../../helpers/dates.js';
import { t } from '../../../../../i18n/index.js';
import type { Step01ValidateChargesQuery } from '../../../../../relay/__generated__/Step01ValidateChargesQuery.graphql.js';
import { useSectionQuery } from '../../../../../relay/section-query.js';
import { Badge } from '../../../../ui/badge.js';
import { Button } from '../../../../ui/button.js';
import { CardContent } from '../../../../ui/card.js';
import { Collapsible } from '../../../../ui/collapsible.js';
import { ApprovalControl } from '../approval-control.js';
import {
  BaseStepCard,
  type BaseStepProps,
  type StepAction,
  type StepStatus,
} from '../step-base.js';
import { StepDetails } from '../step-details.js';
import { savedStep } from '../step-statuses.js';

const approvalStatusQuery = graphql`
  query Step01ValidateChargesQuery($fromDate: TimelessDate!, $toDate: TimelessDate!) {
    accountantApprovalStatus(from: $fromDate, to: $toDate) {
      totalCharges
      approvedCount
      pendingCount
      unapprovedCount
    }
  }
`;

type ApprovalCounts = Step01ValidateChargesQuery['response']['accountantApprovalStatus'];

function percentages({
  totalCharges,
  approvedCount,
  pendingCount,
  unapprovedCount,
}: ApprovalCounts) {
  const share = (count: number) => (count / totalCharges) * 100 || 0;
  return {
    approvedPercentage: share(approvedCount),
    pendingPercentage: share(pendingCount),
    unapprovedPercentage: share(unapprovedCount),
  };
}

/** Where the step stands by the counts alone: done, nearly (under 30% left), or not */
function statusOf(counts: ApprovalCounts): StepStatus {
  const { pendingPercentage, unapprovedPercentage } = percentages(counts);
  if (pendingPercentage === 0 && unapprovedPercentage === 0) {
    return 'completed';
  }
  return pendingPercentage + unapprovedPercentage < 30 ? 'in-progress' : 'pending';
}

interface Step01Props extends BaseStepProps {
  year: number;
  adminBusinessId?: string;
}

export function Step01ValidateCharges(props: Step01Props): ReactElement {
  const { adminBusinessId, id, onStatusChange, year } = props;
  const { status: savedStatus, approval } = savedStep(props.savedSteps, id);
  const [isDetailsExpanded, setIsDetailsExpanded] = useState(false);
  // A step with a saved status is counted only when asked to
  const [isCounting, setIsCounting] = useState(!savedStatus);

  const [{ data, fetching, error }, refetch] = useSectionQuery<Step01ValidateChargesQuery>(
    approvalStatusQuery,
    {
      fromDate: `${year}-01-01` as TimelessDateString,
      toDate: `${year}-12-31` as TimelessDateString,
    },
    { pause: !adminBusinessId || !isCounting },
  );
  const refreshData = useCallback(() => {
    setIsCounting(true);
    void refetch();
  }, [refetch]);

  // No counts until they are fetched: placeholders would claim charges need attention when none
  // were checked
  const chargeData = useMemo(() => {
    const counts = data?.accountantApprovalStatus;
    return counts && { ...counts, ...percentages(counts) };
  }, [data]);
  const countedStatus = chargeData && statusOf(chargeData);

  let finalStatus: StepStatus;
  if (savedStatus) {
    finalStatus = savedStatus;
  } else if (!adminBusinessId) {
    finalStatus = 'blocked';
  } else if (fetching) {
    finalStatus = 'loading';
  } else {
    finalStatus = countedStatus ?? (error ? 'pending' : 'loading');
  }

  // Report status changes to parent
  useEffect(() => {
    onStatusChange?.(id, finalStatus);
  }, [finalStatus, onStatusChange, id]);

  const href = useMemo(() => {
    return ROUTES.CHARGES.ALL({
      byOwners: adminBusinessId ? [adminBusinessId] : undefined,
      fromAnyDate: `${year}-01-01` as TimelessDateString,
      toAnyDate: `${year}-12-31` as TimelessDateString,
      accountantStatus: [AccountantStatus.Pending, AccountantStatus.Unapproved],
      sortBy: {
        field: ChargeSortByField.Date,
        asc: false,
      },
    });
  }, [adminBusinessId, year]);

  const actions = useMemo((): StepAction[] => {
    if (savedStatus) {
      return [
        { label: t('Review Charges'), href, openInNewTab: true },
        { label: t('Revalidate'), onClick: refreshData, disabled: fetching },
      ];
    }
    return [{ label: t('Review Charges'), href, openInNewTab: true }];
  }, [savedStatus, href, refreshData, fetching]);

  const statusMismatch = savedStatus && savedStatus !== countedStatus;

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
      icon={<Eye className="h-4 w-4" />}
      actions={actions}
      isExpanded={isDetailsExpanded}
      footer={
        <div className="w-full flex items-center gap-2 pt-2 border-t">
          <span className="text-sm font-medium">{t('Charge Validation Details')}</span>
          {chargeData ? (
            <Badge variant="outline" className="text-xs">
              {t('{count} need attention', {
                count: chargeData.pendingCount + chargeData.unapprovedCount,
              })}
            </Badge>
          ) : fetching ? null : (
            <Badge variant="outline" className="text-xs text-muted-foreground">
              {t('Not checked')}
            </Badge>
          )}
        </div>
      }
      onToggleExpanded={() => setIsDetailsExpanded(prev => !prev)}
    >
      <Collapsible open={isDetailsExpanded}>
        <StepDetails open={isDetailsExpanded}>
          <CardContent className="pt-0">
            <div className="space-y-4">
              <div className="space-y-3">
                <div className="flex justify-between items-center text-sm">
                  <span className="font-medium">{t('Charge Review Progress')}</span>
                  <div className="flex items-center gap-2">
                    {chargeData && (
                      <span className="text-muted-foreground">
                        {t('{count} total charges', {
                          count: chargeData.totalCharges.toLocaleString(),
                        })}
                      </span>
                    )}
                    <Button variant="ghost" size="sm" onClick={refreshData} disabled={fetching}>
                      {t('Refresh')}
                    </Button>
                  </div>
                </div>

                {chargeData ? (
                  <>
                    {/* Combined Progress Bar */}
                    <div className="relative h-6 bg-gray-200 rounded-full overflow-hidden">
                      <div
                        className="absolute start-0 top-0 h-full bg-green-500 transition-all duration-300"
                        style={{ width: `${chargeData.approvedPercentage}%` }}
                      />
                      <div
                        className="absolute top-0 h-full bg-orange-500 transition-all duration-300"
                        style={{
                          insetInlineStart: `${chargeData.approvedPercentage}%`,
                          width: `${chargeData.pendingPercentage}%`,
                        }}
                      />
                      <div
                        className="absolute top-0 h-full bg-red-500 transition-all duration-300"
                        style={{
                          insetInlineStart: `${chargeData.approvedPercentage + chargeData.pendingPercentage}%`,
                          width: `${chargeData.unapprovedPercentage}%`,
                        }}
                      />
                    </div>

                    {/* Legend */}
                    <div className="grid grid-cols-3 gap-4 text-sm">
                      <div className="flex items-center gap-2">
                        <div className="w-3 h-3 bg-green-500 rounded-full" />
                        <div>
                          <div className="font-medium text-green-700">
                            {t('Approved ({percent}%)', {
                              percent: chargeData.approvedPercentage.toFixed(2),
                            })}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {t('{count} charges', {
                              count: chargeData.approvedCount.toLocaleString(),
                            })}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="w-3 h-3 bg-orange-500 rounded-full" />
                        <div>
                          <div className="font-medium text-orange-700">
                            {t('Pending ({percent}%)', {
                              percent: chargeData.pendingPercentage.toFixed(2),
                            })}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {t('{count} charges', {
                              count: chargeData.pendingCount.toLocaleString(),
                            })}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="w-3 h-3 bg-red-500 rounded-full" />
                        <div>
                          <div className="font-medium text-red-700">
                            {t('Unapproved ({percent}%)', {
                              percent: chargeData.unapprovedPercentage.toFixed(2),
                            })}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {t('{count} charges', {
                              count: chargeData.unapprovedCount.toLocaleString(),
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {t('Counts not loaded. Click Refresh to check.')}
                  </p>
                )}
              </div>

              {chargeData &&
                (chargeData.pendingPercentage > 0 || chargeData.unapprovedPercentage > 0) && (
                  <div className="flex items-center gap-2 p-3 bg-orange-50 rounded-lg border border-orange-200">
                    <AlertCircle className="h-4 w-4 text-orange-600" />
                    <span className="text-sm text-orange-800">
                      {t('{count} charges need review before proceeding', {
                        count: chargeData.pendingCount + chargeData.unapprovedCount,
                      })}
                    </span>
                  </div>
                )}
            </div>
          </CardContent>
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
