import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseCaptureDynamicReportBaselineMutation } from '../relay/__generated__/UseCaptureDynamicReportBaselineMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseCaptureDynamicReportBaselineMutation> = graphql`
  mutation UseCaptureDynamicReportBaselineMutation(
    $name: String!
    $tree: String!
    $snapshot: DynamicReportSnapshotInput!
  ) {
    captureDynamicReportBaseline(name: $name, tree: $tree, snapshot: $snapshot) {
      id
      name
    }
  }
`;

type CaptureDynamicReportBaseline =
  UseCaptureDynamicReportBaselineMutation['response']['captureDynamicReportBaseline'];

type UseCaptureDynamicReportBaseline = {
  fetching: boolean;
  captureDynamicReportBaseline: (
    variables: UseCaptureDynamicReportBaselineMutation['variables'],
  ) => Promise<CaptureDynamicReportBaseline | void>;
};

const NOTIFICATION_ID = 'captureDynamicReportBaseline';

export const useCaptureDynamicReportBaseline = (): UseCaptureDynamicReportBaseline => {
  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `${NOTIFICATION_ID}-${variables.name}`,
    // The mutation backs the toolbar's Save review, so its messages speak of a review.
    loadingMessage: t('Saving review'),
    errorMessage: variables =>
      t('Error saving review for report "{name}"', { name: variables.name }),
    select: data => data.captureDynamicReportBaseline,
    successToast: template => ({
      description: t('Review saved for "{name}" — changes will be tracked from here', {
        name: template.name,
      }),
    }),
  });

  return {
    fetching,
    captureDynamicReportBaseline: execute,
  };
};
