import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseFinalizeReport1322Mutation } from '../relay/__generated__/UseFinalizeReport1322Mutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseFinalizeReport1322Mutation> = graphql`
  mutation UseFinalizeReport1322Mutation($year: Int!, $reason: String) {
    finalizeReport1322(year: $year, reason: $reason) {
      id
      ...UseReport1322_report
    }
  }
`;

type UseFinalizeReport1322 = {
  fetching: boolean;
  /** Resolves to the final copy, or to nothing when the year was not finalized */
  finalizeReport1322: (
    variables: UseFinalizeReport1322Mutation['variables'],
  ) => Promise<UseFinalizeReport1322Mutation['response']['finalizeReport1322'] | void>;
};

/**
 * Finalizes a year's forms 1322 and 1325: the server stores them as computed at that moment. With
 * a failing check it needs a reason. Not deduped: finalizing again on purpose, after the trades
 * changed, sends the same variables.
 */
export const useFinalizeReport1322 = (): UseFinalizeReport1322 => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `finalizeReport1322-${variables.year}`,
    loadingMessage: t('Finalizing forms 1322 and 1325'),
    errorMessage: t('Error finalizing forms 1322 and 1325'),
    select: data => data.finalizeReport1322,
    successToast: (_, variables) => ({
      description: t('Forms 1322 and 1325 of {year} were finalized', { year: variables.year }),
    }),
  });

  return { fetching, finalizeReport1322: execute };
};
