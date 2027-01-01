import { useMemo, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { graphQLErrorsOf, requestErrorMessage } from '../../../../../helpers/response-error.js';
import { t } from '../../../../../i18n/index.js';
import type { Step16Shaam6111Query } from '../../../../../relay/__generated__/Step16Shaam6111Query.graphql.js';
import { useSectionQuery } from '../../../../../relay/section-query.js';
import { ROUTES } from '../../../../../router/routes.js';
import { type BaseStepProps } from '../step-base.js';
import { StepWithLink } from '../step-with-link.js';

const validationQuery = graphql`
  query Step16Shaam6111Query($year: Int!, $businessId: UUID) {
    shaam6111(year: $year, businessId: $businessId) {
      id
      validation {
        isValid
      }
    }
  }
`;

interface Step16Props extends BaseStepProps {
  year: number;
  adminBusinessId?: string;
}

/** Done once the year's 6111 passes validation with no blocking errors, and is confirmed */
export function Step16Shaam6111({ adminBusinessId, year, ...props }: Step16Props): ReactElement {
  const href = useMemo(() => `${ROUTES.REPORTS.SHAAM_6111}?year=${year}`, [year]);
  // `quiet`: the step shows a failure itself
  const [{ data, fetching, error }] = useSectionQuery<Step16Shaam6111Query>(
    validationQuery,
    { year, businessId: adminBusinessId },
    { pause: !adminBusinessId, quiet: true },
  );
  const isValid = !!data?.shaam6111.validation.isValid;
  // the server could not compute the report (missing settings, no admin context, ...): not ready,
  // whatever was saved. A network error says nothing about the report, so it keeps the saved status
  const failedToCompute = !fetching && graphQLErrorsOf(error).length > 0;
  // until the check returns, keep the saved status (so the audit progress doesn't dip on every
  // load), but don't allow marking the step done
  const isKnown = (!!data && !fetching) || failedToCompute;

  let notReadyMessage = t(
    'The 6111 report has blocking errors; fix them before marking this step done.',
  );
  if (fetching) {
    notReadyMessage = t('Checking the 6111 report…');
  } else if (error) {
    notReadyMessage = t('The 6111 report could not be computed: {message}', {
      message: requestErrorMessage(error),
    });
  }

  return (
    <StepWithLink
      {...props}
      stepId="16"
      adminBusinessId={adminBusinessId}
      year={year}
      description={t('Generate the 6111 report; it must pass validation with no blocking errors')}
      links={[{ label: t('Open 6111 Report'), href }]}
      ready={!isKnown || (isValid && !failedToCompute)}
      canMarkDone={isKnown && isValid && !failedToCompute}
      notReadyMessage={notReadyMessage}
    />
  );
}
