import {
  SetAnnualAuditCutoffReviewDocument,
  type SetAnnualAuditCutoffReviewMutation,
  type SetAnnualAuditCutoffReviewMutationVariables,
} from '../gql/graphql.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation SetAnnualAuditCutoffReview($input: SetAnnualAuditCutoffReviewInput!) {
    setAnnualAuditCutoffReview(input: $input) {
      id
      stepId
      status
      evidence
    }
  }
`;

type UseSetAnnualAuditCutoffReview = {
  fetching: boolean;
  setCutoffReview: (
    variables: SetAnnualAuditCutoffReviewMutationVariables,
  ) => Promise<SetAnnualAuditCutoffReviewMutation['setAnnualAuditCutoffReview'] | void>;
};

const NOTIFICATION_ID = 'setAnnualAuditCutoffReview';

/** Dismisses a bill after year end, or acknowledges a swing, with a note (or clears either). */
export const useSetAnnualAuditCutoffReview = (): UseSetAnnualAuditCutoffReview => {
  const { fetching, execute } = useApiMutation({
    document: SetAnnualAuditCutoffReviewDocument,
    notificationId: ({ input }) => `${NOTIFICATION_ID}-${input.kind}-${input.key ?? 'all'}`,
    loadingMessage: ({ input }) => (input.clear ? 'Reopening...' : 'Saving review...'),
    errorMessage: 'Error saving the cut-off review',
    select: data => data.setAnnualAuditCutoffReview,
    successToast: (_result, { input }) => ({
      title: input.clear ? 'Reopened' : 'Review saved',
    }),
  });

  return { fetching, setCutoffReview: execute };
};
