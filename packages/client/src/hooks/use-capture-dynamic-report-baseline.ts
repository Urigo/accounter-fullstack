import {
  CaptureDynamicReportBaselineDocument,
  type CaptureDynamicReportBaselineMutation,
  type CaptureDynamicReportBaselineMutationVariables,
} from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation CaptureDynamicReportBaseline(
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
  CaptureDynamicReportBaselineMutation['captureDynamicReportBaseline'];

type UseCaptureDynamicReportBaseline = {
  fetching: boolean;
  captureDynamicReportBaseline: (
    variables: CaptureDynamicReportBaselineMutationVariables,
  ) => Promise<CaptureDynamicReportBaseline | void>;
};

const NOTIFICATION_ID = 'captureDynamicReportBaseline';

export const useCaptureDynamicReportBaseline = (): UseCaptureDynamicReportBaseline => {
  const { fetching, execute } = useApiMutation({
    document: CaptureDynamicReportBaselineDocument,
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
