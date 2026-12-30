import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseAddSortCodeMutation } from '../relay/__generated__/UseAddSortCodeMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseAddSortCodeMutation> = graphql`
  mutation UseAddSortCodeMutation(
    $key: Int!
    $name: String!
    $defaultIrsCode: Int
    $taxTreatment: SortCodeTaxTreatment
  ) {
    addSortCode(
      key: $key
      name: $name
      defaultIrsCode: $defaultIrsCode
      taxTreatment: $taxTreatment
    )
  }
`;

type UseAddSortCode = {
  fetching: boolean;
  addSortCode: (variables: UseAddSortCodeMutation['variables']) => Promise<void>;
};

const NOTIFICATION_ID = 'addSortCode';

export const useAddSortCode = (): UseAddSortCode => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.name}`,
    loadingMessage: t('Adding sort code'),
    errorMessage: variables => t('Error adding new sort code [{name}]', { name: variables.name }),
    select: () => void 0,
    successToast: (_result, variables) => ({
      description: t('"{name}" sort code was successfully added', { name: variables.name }),
    }),
  });

  return {
    fetching,
    addSortCode: execute,
  };
};
