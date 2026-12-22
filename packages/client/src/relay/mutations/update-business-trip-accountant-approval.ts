import { graphql } from 'react-relay';
import type { UpdateBusinessTripAccountantApprovalMutation } from '../__generated__/UpdateBusinessTripAccountantApprovalMutation.graphql.js';
import type { useUpdateBusinessTripAccountantApproval } from '../../hooks/use-update-business-trip-accountant-approval.js';
import { useRelayApiMutation } from './use-relay-api-mutation.js';

const mutation = graphql`
  mutation UpdateBusinessTripAccountantApprovalMutation(
    $businessTripId: UUID!
    $status: AccountantStatus!
  ) {
    updateBusinessTripAccountantApproval(businessTripId: $businessTripId, approvalStatus: $status)
  }
`;

type Hook = ReturnType<typeof useUpdateBusinessTripAccountantApproval>;

/** `useUpdateBusinessTripAccountantApproval` through Relay. */
export const useUpdateBusinessTripAccountantApprovalRelay: typeof useUpdateBusinessTripAccountantApproval =
  () => {
    const { fetching, execute } = useRelayApiMutation<
      UpdateBusinessTripAccountantApprovalMutation,
      undefined,
      UpdateBusinessTripAccountantApprovalMutation['response']['updateBusinessTripAccountantApproval']
    >({
      mutation,
      notificationId: variables =>
        `updateBusinessTripAccountantApproval-${variables.businessTripId}`,
      loadingMessage: 'Updating accountant approval status',
      errorMessage: variables =>
        `Error toggling accountant approval for trip [${variables.businessTripId}]`,
      select: data => data.updateBusinessTripAccountantApproval,
      successToast: { description: 'Accountant approval status updated' },
    });
    return {
      fetching,
      updateBusinessTripAccountantApproval:
        execute as unknown as Hook['updateBusinessTripAccountantApproval'],
    };
  };
