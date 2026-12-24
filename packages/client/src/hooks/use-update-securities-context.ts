import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateSecuritiesContextMutation } from '../relay/__generated__/UseUpdateSecuritiesContextMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateSecuritiesContextMutation> = graphql`
  mutation UseUpdateSecuritiesContextMutation($input: SecuritiesContextInput!) {
    updateSecuritiesContext(input: $input) {
      id
      foreignSecuritiesBusiness {
        id
        name
      }
      sortCode {
        id
        key
        name
      }
      taxCategories {
        id
        key
        taxCategory {
          id
          name
        }
      }
    }
  }
`;

type SecuritiesContext = UseUpdateSecuritiesContextMutation['response']['updateSecuritiesContext'];

type UseUpdateSecuritiesContext = {
  fetching: boolean;
  updateSecuritiesContext: (
    variables: UseUpdateSecuritiesContextMutation['variables'],
  ) => Promise<SecuritiesContext | void>;
};

const NOTIFICATION_ID = 'updateSecuritiesContext';

export const useUpdateSecuritiesContext = (): UseUpdateSecuritiesContext => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Saving securities settings'),
    errorMessage: t('Error saving securities settings'),
    select: data => data.updateSecuritiesContext,
    successToast: { description: t('Securities settings saved') },
  });

  return {
    fetching,
    updateSecuritiesContext: execute,
  };
};
