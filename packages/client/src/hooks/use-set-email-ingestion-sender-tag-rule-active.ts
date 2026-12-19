import {
  SetEmailIngestionSenderTagRuleActiveDocument,
  type SetEmailIngestionSenderTagRuleActiveMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation SetEmailIngestionSenderTagRuleActive($id: UUID!, $isActive: Boolean!) {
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
    variables: SetEmailIngestionSenderTagRuleActiveMutationVariables,
  ) => Promise<unknown>;
};

export const useSetEmailIngestionSenderTagRuleActive =
  (): UseSetEmailIngestionSenderTagRuleActive => {
    const { fetching, execute } = useApiMutation({
      document: SetEmailIngestionSenderTagRuleActiveDocument,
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
