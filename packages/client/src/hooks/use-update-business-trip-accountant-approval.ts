import { graphql } from 'react-relay';
import { type AccountantStatus } from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import type { UseUpdateBusinessTripAccountantApprovalMutation } from '../relay/__generated__/UseUpdateBusinessTripAccountantApprovalMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateBusinessTripAccountantApprovalMutation> = graphql`
  mutation UseUpdateBusinessTripAccountantApprovalMutation(
    $businessTripId: UUID!
    $status: AccountantStatus!
  ) {
    updateBusinessTripAccountantApproval(businessTripId: $businessTripId, approvalStatus: $status)
  }
`;

type UseUpdateBusinessTripAccountantApproval = {
  fetching: boolean;
  updateBusinessTripAccountantApproval: (
    variables: UseUpdateBusinessTripAccountantApprovalMutation['variables'],
  ) => Promise<AccountantStatus | void>;
};

const NOTIFICATION_ID = 'updateBusinessTripAccountantApproval';

export const useUpdateBusinessTripAccountantApproval =
  (): UseUpdateBusinessTripAccountantApproval => {
    // TODO: add authentication
    // TODO: add local data update method after change

    const { fetching, execute } = useApiMutation({
      mutation,
      notificationId: variables => `${NOTIFICATION_ID}-${variables.businessTripId}`,
      loadingMessage: t('Updating accountant approval status'),
      errorMessage: variables =>
        t('Error toggling accountant approval for trip [{businessTripId}]', {
          businessTripId: variables.businessTripId,
        }),
      select: data => data.updateBusinessTripAccountantApproval,
      successToast: { description: t('Accountant approval status updated') },
    });

    return {
      fetching,
      updateBusinessTripAccountantApproval: execute,
    };
  };
