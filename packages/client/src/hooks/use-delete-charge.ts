import { useCallback } from 'react';
import { graphql } from 'react-relay';
import { notifyDiscussionsChanged } from '../components/charges/discussions/discussion-changes.js';
import {
  discussionsToDeleteMismatch,
  type DiscussionsChanged,
} from '../helpers/discussions-to-delete.js';
import { t } from '../i18n/index.js';
import type { UseDeleteChargeMutation } from '../relay/__generated__/UseDeleteChargeMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseDeleteChargeMutation> = graphql`
  mutation UseDeleteChargeMutation($chargeId: UUID!, $discussionsToDelete: Int) {
    deleteCharge(chargeId: $chargeId, discussionsToDelete: $discussionsToDelete)
  }
`;

type UseDeleteCharge = {
  fetching: boolean;
  /**
   * Resolves to `true` once the charge is deleted and `false` when the delete failed (already
   * reported). When the charge's own discussions are not `discussionsToDelete`, nothing is deleted
   * and nothing reported: it resolves to the actual number, for the dialog to show and ask again.
   */
  deleteCharge: (
    variables: UseDeleteChargeMutation['variables'],
  ) => Promise<boolean | DiscussionsChanged>;
};

const NOTIFICATION_ID = 'deleteCharge';

export const useDeleteCharge = (): UseDeleteCharge => {
  // TODO: add authentication
  // TODO: add local data delete method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.chargeId}`,
    loadingMessage: t('Deleting charge'),
    errorMessage: variables =>
      t('Error deleting charge ID [{chargeId}]', { chargeId: variables.chargeId }),
    select: (data): boolean | DiscussionsChanged => {
      if (data.deleteCharge === false) {
        throw new Error('Unsuccessful deletion');
      }
      return data.deleteCharge;
    },
    refusal: error => {
      const discussions = discussionsToDeleteMismatch(error);
      return discussions === null ? undefined : { discussionsChanged: discussions };
    },
    successToast: { description: t('Charge was deleted') },
  });

  const deleteCharge = useCallback(
    async (variables: UseDeleteChargeMutation['variables']) => {
      const result = (await execute(variables)) ?? false;
      if (result === true && (variables.discussionsToDelete ?? 0) > 0) {
        // The charge's discussions went with it: the open-issues counts read again. A charge with
        // none changes no count, so nothing is read again for it.
        notifyDiscussionsChanged();
      }
      return result;
    },
    [execute],
  );

  return {
    fetching,
    deleteCharge,
  };
};
