import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseInitializeFinancialStatementsSettingsMutation } from '../relay/__generated__/UseInitializeFinancialStatementsSettingsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseInitializeFinancialStatementsSettingsMutation> = graphql`
  mutation UseInitializeFinancialStatementsSettingsMutation(
    $year: Int!
    $fromYear: Int
    $fromStandardLayout: Boolean
  ) {
    initializeFinancialStatementsSettings(
      year: $year
      fromYear: $fromYear
      fromStandardLayout: $fromStandardLayout
    ) {
      id
      year
      settings
      inheritFromYear
      balanceSheetTemplateName
      profitAndLossTemplateName
      finalizedAt
      updatedAt
    }
  }
`;

type UseInitializeFinancialStatementsSettings = {
  fetching: boolean;
  initializeFinancialStatementsSettings: (
    variables: UseInitializeFinancialStatementsSettingsMutation['variables'],
  ) => Promise<
    | UseInitializeFinancialStatementsSettingsMutation['response']['initializeFinancialStatementsSettings']
    | void
  >;
};

/**
 * Starts the settings of a year that has none: a copy of another year's, or the standard layout
 * (`fromStandardLayout`, which the server needs to be told when an earlier year has settings).
 * It creates the year's row, so an accidental repeat is blocked.
 */
export const useInitializeFinancialStatementsSettings =
  (): UseInitializeFinancialStatementsSettings => {
    const { fetching, execute } = useApiMutation({
      mutation,
      notificationId: variables => `initializeFinancialStatementsSettings-${variables.year}`,
      loadingMessage: t('Starting the financial statements settings'),
      errorMessage: t('Error starting the financial statements settings'),
      select: data => data.initializeFinancialStatementsSettings,
      successToast: { description: t('Financial statements settings started') },
      dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    });

    return { fetching, initializeFinancialStatementsSettings: execute };
  };
