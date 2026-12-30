import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseSetEmailIngestionSenderTagRuleActiveMutation } from '../relay/__generated__/UseSetEmailIngestionSenderTagRuleActiveMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseSetEmailIngestionSenderTagRuleActiveMutation> = graphql`
  mutation UseSetEmailIngestionSenderTagRuleActiveMutation($id: UUID!, $isActive: Boolean!) {
    setEmailIngestionSenderTagRuleActive(id: $id, isActive: $isActive) {
      __typename
      ... on EmailIngestionSenderTagRule {
        id
        isActive
      }
      ... on CommonError {
        message
      }
    }
  }
`;

type UseSetEmailIngestionSenderTagRuleActive = {
  fetching: boolean;
  setSenderTagRuleActive: (
    variables: UseSetEmailIngestionSenderTagRuleActiveMutation['variables'],
  ) => Promise<unknown>;
};

export const useSetEmailIngestionSenderTagRuleActive =
  (): UseSetEmailIngestionSenderTagRuleActive => {
    const { fetching, execute } = useApiMutation({
      mutation,
      notificationId: variables => `setEmailIngestionSenderTagRuleActive-${variables.id}`,
      loadingMessage: variables =>
        variables.isActive ? t('Turning sender tag rule on') : t('Turning sender tag rule off'),
      errorMessage: t('Error updating the sender tag rule'),
      commonErrorPath: 'setEmailIngestionSenderTagRuleActive',
      select: data => data.setEmailIngestionSenderTagRuleActive,
      successToast: (_result, variables) => ({
        description: variables.isActive ? t('Sender tag rule is on') : t('Sender tag rule is off'),
      }),
    });

    return { fetching, setSenderTagRuleActive: execute };
  };
