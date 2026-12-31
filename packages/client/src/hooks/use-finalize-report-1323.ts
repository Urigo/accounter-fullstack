import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseFinalizeReport1323Mutation } from '../relay/__generated__/UseFinalizeReport1323Mutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseFinalizeReport1323Mutation> = graphql`
  mutation UseFinalizeReport1323Mutation($year: Int!, $reason: String) {
    finalizeReport1323(year: $year, reason: $reason) {
      id
      ...UseReport1323_report
    }
  }
`;

type UseFinalizeReport1323 = {
  fetching: boolean;
  /** Resolves to the final copy, or to nothing when the year was not finalized */
  finalizeReport1323: (
    variables: UseFinalizeReport1323Mutation['variables'],
  ) => Promise<UseFinalizeReport1323Mutation['response']['finalizeReport1323'] | void>;
};

/**
 * Finalizes a year's form 1323: the server stores it as computed at that moment. With
 * a failing check it needs a reason. Not deduped: finalizing again on purpose, after the books
 * changed, sends the same variables.
 */
export const useFinalizeReport1323 = (): UseFinalizeReport1323 => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `finalizeReport1323-${variables.year}`,
    loadingMessage: t('Finalizing form 1323'),
    errorMessage: t('Error finalizing form 1323'),
    select: data => data.finalizeReport1323,
    successToast: (_, variables) => ({
      description: t('Form 1323 of {year} was finalized', { year: variables.year }),
    }),
  });

  return { fetching, finalizeReport1323: execute };
};
