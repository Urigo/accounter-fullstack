import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseSaveFinancialStatementsSettingsMutation } from '../relay/__generated__/UseSaveFinancialStatementsSettingsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseSaveFinancialStatementsSettingsMutation> = graphql`
  mutation UseSaveFinancialStatementsSettingsMutation(
    $year: Int!
    $settings: String!
    $expectedUpdatedAt: DateTime
  ) {
    saveFinancialStatementsSettings(
      year: $year
      settings: $settings
      expectedUpdatedAt: $expectedUpdatedAt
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

type Saved =
  UseSaveFinancialStatementsSettingsMutation['response']['saveFinancialStatementsSettings'];

/**
 * A save's outcome: what the server stored, or the messages it refused the settings with (each one
 * holds a sentence per line).
 */
export type SaveFinancialStatementsSettingsResult =
  { saved: Saved; refusal: null } | { saved: null; refusal: string[] };

type UseSaveFinancialStatementsSettings = {
  fetching: boolean;
  /** Resolves to nothing when the save failed for a reason other than the settings themselves. */
  saveFinancialStatementsSettings: (
    variables: UseSaveFinancialStatementsSettingsMutation['variables'],
  ) => Promise<SaveFinancialStatementsSettingsResult | void>;
};

/**
 * How the server's refusal of a save over someone else's change starts. The year and the rest of
 * the sentence follow; the screen offers to read the stored settings when it sees it.
 */
const CHANGED_SINCE_READ =
  /^The settings of the financial statements of \d+ were changed since they were read/;

/** Whether a refused save was refused because the settings changed since the draft was read. */
export function isChangedSinceRead(sentence: string): boolean {
  return CHANGED_SINCE_READ.test(sentence);
}

/**
 * Saves the whole settings of a year's financial statements. The server refuses settings that do
 * not hold together with one sentence per problem, joined by line breaks in one error: the screen
 * lists them beside the editor, so they are handed back instead of raised as a toast. With
 * `expectedUpdatedAt`, the `updatedAt` the draft started from, the server also refuses a save over
 * settings that someone else has saved since.
 */
export const useSaveFinancialStatementsSettings = (): UseSaveFinancialStatementsSettings => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `saveFinancialStatementsSettings-${variables.year}`,
    loadingMessage: t('Saving the financial statements settings'),
    errorMessage: t('Error saving the financial statements settings'),
    select: (data): SaveFinancialStatementsSettingsResult => ({
      saved: data.saveFinancialStatementsSettings,
      refusal: null,
    }),
    refusal: (error): SaveFinancialStatementsSettingsResult | undefined => {
      const refused = error.graphQLErrors.filter(
        graphQLError => graphQLError.extensions?.['code'] === 'BAD_USER_INPUT',
      );
      if (refused.length === 0) {
        return undefined;
      }
      return {
        saved: null,
        refusal: refused.map(graphQLError => graphQLError.message),
      };
    },
    successToast: { description: t('Financial statements settings saved') },
  });

  return { fetching, saveFinancialStatementsSettings: execute };
};
