import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseInitializeTaxAdjustmentDocumentSettingsMutation } from '../relay/__generated__/UseInitializeTaxAdjustmentDocumentSettingsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseInitializeTaxAdjustmentDocumentSettingsMutation> = graphql`
  mutation UseInitializeTaxAdjustmentDocumentSettingsMutation(
    $year: Int!
    $fromYear: Int
    $fromStandardText: Boolean
  ) {
    initializeTaxAdjustmentDocumentSettings(
      year: $year
      fromYear: $fromYear
      fromStandardText: $fromStandardText
    ) {
      id
      year
      settings
      inheritFromYear
      finalizedAt
      updatedAt
    }
  }
`;

type UseInitializeTaxAdjustmentDocumentSettings = {
  fetching: boolean;
  initializeTaxAdjustmentDocumentSettings: (
    variables: UseInitializeTaxAdjustmentDocumentSettingsMutation['variables'],
  ) => Promise<
    | UseInitializeTaxAdjustmentDocumentSettingsMutation['response']['initializeTaxAdjustmentDocumentSettings']
    | void
  >;
};

/**
 * Starts the settings of a year that has none: a copy of another year's, or the standard text
 * (`fromStandardText`, which the server needs to be told when an earlier year has settings). It
 * creates the year's row, so an accidental repeat is blocked.
 */
export const useInitializeTaxAdjustmentDocumentSettings =
  (): UseInitializeTaxAdjustmentDocumentSettings => {
    const { fetching, execute } = useApiMutation({
      mutation,
      notificationId: variables => `initializeTaxAdjustmentDocumentSettings-${variables.year}`,
      loadingMessage: t('Starting the tax adjustment document'),
      errorMessage: t('Error starting the tax adjustment document'),
      select: data => data.initializeTaxAdjustmentDocumentSettings,
      successToast: { description: t('Tax adjustment document started') },
      dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    });

    return { fetching, initializeTaxAdjustmentDocumentSettings: execute };
  };
