import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseCreditShareholdersBusinessTripTnsMutation } from '../relay/__generated__/UseCreditShareholdersBusinessTripTnsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseCreditShareholdersBusinessTripTnsMutation> = graphql`
  mutation UseCreditShareholdersBusinessTripTnsMutation($businessTripId: UUID!) {
    creditShareholdersBusinessTripTravelAndSubsistence(businessTripId: $businessTripId)
  }
`;

type UseCreditShareholdersBusinessTripTravelAndSubsistence = {
  fetching: boolean;
  /** Resolves to the number of charges generated, or to nothing on failure. */
  creditShareholders: (
    variables: UseCreditShareholdersBusinessTripTnsMutation['variables'],
  ) => Promise<number | void>;
};

const NOTIFICATION_ID = 'creditShareholdersBusinessTripTravelAndSubsistence';

export const useCreditShareholdersBusinessTripTnS =
  (): UseCreditShareholdersBusinessTripTravelAndSubsistence => {
    // TODO: add authentication
    // TODO: add local data update method after change

    const { fetching, execute } = useApiMutation({
      mutation,
      dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
      notificationId: variables => `${NOTIFICATION_ID}-${variables.businessTripId}`,
      loadingMessage: t('Crediting Shareholders'),
      errorMessage: variables =>
        t('Error crediting shareholders for trip ID {businessTripId}', {
          businessTripId: variables.businessTripId,
        }),
      select: data => data.creditShareholdersBusinessTripTravelAndSubsistence.length,
      successToast: chargesCount => ({
        title: t('Shareholders Credited'),
        description: t('{chargesCount} Corresponding charges were successfully generated', {
          chargesCount,
        }),
      }),
    });

    return {
      fetching,
      creditShareholders: execute,
    };
  };
