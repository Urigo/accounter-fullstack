import { useEffect, useState, type ReactElement } from 'react';
import { AlertCircle, Calculator, Info } from 'lucide-react';
import { graphql } from 'react-relay';
import {
  AnnualAuditOpeningBalanceUserType,
  type AnnualAuditStepStatus,
} from '../../../../../gql/schema-types.js';
import { requestErrorMessage } from '../../../../../helpers/response-error.js';
import { t } from '../../../../../i18n/index.js';
import { serverText } from '../../../../../i18n/server-text.js';
import type { Step03OpeningBalanceQuery } from '../../../../../relay/__generated__/Step03OpeningBalanceQuery.graphql.js';
import { useSectionQuery } from '../../../../../relay/section-query.js';
import { Alert, AlertDescription, AlertTitle } from '../../../../ui/alert.js';
import { Collapsible } from '../../../../ui/collapsible.js';
import { ApprovalControl } from '../approval-control.js';
import { BaseStepCard, type BaseStepProps, type StepStatus } from '../step-base.js';
import { StepDetails } from '../step-details.js';
import { gqlStatusToStepStatus, savedStep } from '../step-statuses.js';
import { ContinuingOpeningBalanceCheck } from './continuing-check.js';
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
          <StepDetails open={isExpanded} className="space-y-2 pt-2">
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

            {/* ── CONTINUING: the check against the signed-off balances + approval ── */}
            {statusInfo?.userType === AnnualAuditOpeningBalanceUserType.Continuing && (
              <ContinuingOpeningBalanceCheck
                ownerId={adminBusinessId}
                year={year}
                stepId={id}
                {...approval}
                isOpen={isExpanded}
              />
            )}
          </StepDetails>
        </Collapsible>
      )}
    </>
  );
}
