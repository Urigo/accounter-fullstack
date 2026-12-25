import { useEffect, useState, type ReactElement } from 'react';
import { AlertCircle, Calculator, Info } from 'lucide-react';
import { graphql } from 'react-relay';
import { ROUTES } from '@/router/routes.js';
import {
  AnnualAuditOpeningBalanceUserType,
  type AnnualAuditStepStatus,
} from '../../../../../gql/schema-types.js';
import type { TimelessDateString } from '../../../../../helpers/dates.js';
import { requestErrorMessage } from '../../../../../helpers/response-error.js';
import { t } from '../../../../../i18n/index.js';
import { serverText } from '../../../../../i18n/server-text.js';
import type { Step03OpeningBalanceQuery } from '../../../../../relay/__generated__/Step03OpeningBalanceQuery.graphql.js';
import { useSectionQuery } from '../../../../../relay/section-query.js';
import { Alert, AlertDescription, AlertTitle } from '../../../../ui/alert.js';
import { Collapsible, CollapsibleContent } from '../../../../ui/collapsible.js';
import { ApprovalControl } from '../approval-control.js';
import { BaseStepCard, type BaseStepProps, type StepStatus } from '../step-base.js';
import { gqlStatusToStepStatus, savedStep } from '../step-statuses.js';
import { MigratingSubsteps } from './migrating-substep.js';

const openingBalanceQuery = graphql`
  query Step03OpeningBalanceQuery($ownerId: UUID!, $year: Int!) {
    annualAuditOpeningBalanceStatus(ownerId: $ownerId, year: $year) {
      id
      userType
      balanceChargeId
      derivedStatus
      errorMessage
    }
  }
`;

interface Step03Props extends BaseStepProps {
  year: number;
  adminBusinessId?: string;
}

export function Step03OpeningBalance(props: Step03Props): ReactElement {
  const { adminBusinessId, id, onStatusChange, year } = props;
  const { status: savedStatus, approval } = savedStep(props.savedSteps, id);
  const [isExpanded, setIsExpanded] = useState(false);

  // `quiet`: the step shows a failure itself
  const [{ data, fetching, error }] = useSectionQuery<Step03OpeningBalanceQuery>(
    openingBalanceQuery,
    { ownerId: adminBusinessId ?? '', year },
    { pause: !adminBusinessId, quiet: true },
  );
  const statusInfo = data?.annualAuditOpeningBalanceStatus;

  // What someone approved stands over what the books say
  let finalStatus: StepStatus;
  if (savedStatus) {
    finalStatus = savedStatus;
  } else if (!adminBusinessId) {
    finalStatus = 'blocked';
  } else if (fetching) {
    finalStatus = 'loading';
  } else {
    finalStatus = statusInfo
      ? gqlStatusToStepStatus(statusInfo.derivedStatus as AnnualAuditStepStatus)
      : 'pending';
  }

  useEffect(() => {
    onStatusChange?.(id, finalStatus);
  }, [finalStatus, onStatusChange, id]);

  return (
    <>
      <BaseStepCard
        {...props}
        status={finalStatus}
        icon={<Calculator className="h-4 w-4" />}
        isExpanded={isExpanded}
        onToggleExpanded={() => setIsExpanded(!isExpanded)}
      />

      {adminBusinessId && (
        <Collapsible open={isExpanded}>
          <CollapsibleContent className="space-y-2 pt-2">
            {/* ── ERROR ── */}
            {statusInfo?.userType === AnnualAuditOpeningBalanceUserType.Error && (
              <Alert variant="destructive" className="ms-8">
                <AlertCircle className="h-4 w-4" />
                <AlertTitle>{t('Configuration Error')}</AlertTitle>
                <AlertDescription>
                  {statusInfo.errorMessage && serverText(statusInfo.errorMessage)}
                </AlertDescription>
              </Alert>
            )}

            {/* ── NEW ── */}
            {statusInfo?.userType === AnnualAuditOpeningBalanceUserType.New && (
              <Alert className="ms-8">
                <Info className="h-4 w-4" />
                <AlertTitle>{t('No Opening Balance Required')}</AlertTitle>
                <AlertDescription>
                  {t(
                    'First year of both business establishment and Accounter usage — opening balance is not required.',
                  )}
                </AlertDescription>
              </Alert>
            )}

            {/* ── Failed read ── */}
            {!statusInfo && error && (
              <Alert variant="destructive" className="ms-8">
                <AlertCircle className="h-4 w-4" />
                <AlertTitle>{t('Could not check the opening balance')}</AlertTitle>
                <AlertDescription>{requestErrorMessage(error)}</AlertDescription>
              </Alert>
            )}

            {/* ── MIGRATING: substep checklist + approval ── */}
            {statusInfo?.userType === AnnualAuditOpeningBalanceUserType.Migrating && (
              <>
                <MigratingSubsteps
                  year={year}
                  adminBusinessId={adminBusinessId}
                  balanceChargeId={statusInfo.balanceChargeId ?? null}
                />

                <div className="ps-8">
                  <ApprovalControl
                    ownerId={adminBusinessId}
                    year={year}
                    stepId={id}
                    {...approval}
                  />
                </div>
              </>
            )}

            {/* ── CONTINUING: review link + approval ── */}
            {statusInfo?.userType === AnnualAuditOpeningBalanceUserType.Continuing && (
              <>
                <Alert className="ms-8">
                  <Info className="h-4 w-4" />
                  <AlertTitle>{t('Verify Prior-Year Closing Balance')}</AlertTitle>
                  <AlertDescription className="pb-4">
                    {t(
                      'Prior-year closing balances are already in the system. Review the prior-year data and approve once confirmed.',
                    )}
                  </AlertDescription>
                  <a
                    href={ROUTES.REPORTS.TRIAL_BALANCE({
                      toDate: `${year - 1}-12-31` as TimelessDateString,
                      ownerIds: [adminBusinessId],
                    })}
                    target="_blank"
                    rel="noreferrer"
                    onClick={event => event.stopPropagation()}
                    className="text-sm text-hc-accent-fg underline-offset-4 hover:underline"
                  >
                    {t('View prior-year ({year}) trial balance →', { year: year - 1 })}
                  </a>
                </Alert>
                <div className="ps-8">
                  <ApprovalControl
                    ownerId={adminBusinessId}
                    year={year}
                    stepId={id}
                    {...approval}
                  />
                </div>
              </>
            )}
          </CollapsibleContent>
        </Collapsible>
      )}
    </>
  );
}
