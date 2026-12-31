import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseSetDynamicReportThreadResolvedMutation } from '../relay/__generated__/UseSetDynamicReportThreadResolvedMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseSetDynamicReportThreadResolvedMutation> = graphql`
  mutation UseSetDynamicReportThreadResolvedMutation($threadId: UUID!, $resolved: Boolean!) {
    setDynamicReportThreadResolved(threadId: $threadId, resolved: $resolved) {
      id
      resolvedAt
    }
  }
`;

type SetDynamicReportThreadResolved =
  UseSetDynamicReportThreadResolvedMutation['response']['setDynamicReportThreadResolved'];

type UseSetDynamicReportThreadResolved = {
  fetching: boolean;
  setDynamicReportThreadResolved: (
    variables: UseSetDynamicReportThreadResolvedMutation['variables'],
  ) => Promise<SetDynamicReportThreadResolved | void>;
};

const NOTIFICATION_ID = 'setDynamicReportThreadResolved';

export const useSetDynamicReportThreadResolved = (): UseSetDynamicReportThreadResolved => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.threadId}`,
    loadingMessage: variables =>
      variables.resolved ? t('Resolving thread') : t('Reopening thread'),
    errorMessage: variables =>
      variables.resolved ? t('Error resolving thread') : t('Error reopening thread'),
    errorDescription: (error, variables) =>
      error instanceof Error
        ? error.message
        : variables.resolved
          ? t('Error resolving thread')
          : t('Error reopening thread'),
    select: data => data.setDynamicReportThreadResolved,
    successToast: (_, variables) => ({
      description: variables.resolved ? t('Thread resolved') : t('Thread reopened'),
    }),
  });

  return {
    fetching,
    setDynamicReportThreadResolved: execute,
  };
};
