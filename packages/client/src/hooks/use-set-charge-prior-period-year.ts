import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseSetChargePriorPeriodYearMutation } from '../relay/__generated__/UseSetChargePriorPeriodYearMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseSetChargePriorPeriodYearMutation> = graphql`
  mutation UseSetChargePriorPeriodYearMutation($chargeId: UUID!, $belongsToYear: Int) {
    setChargePriorPeriodYear(chargeId: $chargeId, belongsToYear: $belongsToYear) {
      id
      priorPeriodYear
      ...ChargeRows_charges
    }
  }
`;

type Charge = UseSetChargePriorPeriodYearMutation['response']['setChargePriorPeriodYear'];

type UseSetChargePriorPeriodYear = {
  fetching: boolean;
  /** Answers the charge, or nothing when the server refused (which was reported) */
  setChargePriorPeriodYear: (
    variables: UseSetChargePriorPeriodYearMutation['variables'],
  ) => Promise<Charge | void>;
};

const NOTIFICATION_ID = 'setChargePriorPeriodYear';

/** Marks a charge as belonging to an earlier tax year; `belongsToYear: null` removes the mark. */
export const useSetChargePriorPeriodYear = (): UseSetChargePriorPeriodYear => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.chargeId}`,
    loadingMessage: t('Updating charge'),
    errorMessage: variables =>
      t('Error updating charge ID [{chargeId}]', { chargeId: variables.chargeId }),
    select: data => data.setChargePriorPeriodYear,
    successToast: { description: t('Prior period updated') },
  });

  return {
    fetching,
    setChargePriorPeriodYear: execute,
  };
};
