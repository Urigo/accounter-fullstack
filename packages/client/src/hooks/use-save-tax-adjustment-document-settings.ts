import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseSaveTaxAdjustmentDocumentSettingsMutation } from '../relay/__generated__/UseSaveTaxAdjustmentDocumentSettingsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseSaveTaxAdjustmentDocumentSettingsMutation> = graphql`
  mutation UseSaveTaxAdjustmentDocumentSettingsMutation(
    $year: Int!
    $settings: String!
    $expectedUpdatedAt: DateTime
  ) {
    saveTaxAdjustmentDocumentSettings(
      year: $year
      settings: $settings
      expectedUpdatedAt: $expectedUpdatedAt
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

type Saved =
  UseSaveTaxAdjustmentDocumentSettingsMutation['response']['saveTaxAdjustmentDocumentSettings'];

/** A save's outcome: what the server stored, or the sentences it refused the settings with. */
export type SaveTaxAdjustmentDocumentSettingsResult =
  { saved: Saved; refusal: null } | { saved: null; refusal: string[] };

type UseSaveTaxAdjustmentDocumentSettings = {
  fetching: boolean;
  /** Resolves to nothing when the save failed for a reason other than the settings themselves. */
  saveTaxAdjustmentDocumentSettings: (
    variables: UseSaveTaxAdjustmentDocumentSettingsMutation['variables'],
  ) => Promise<SaveTaxAdjustmentDocumentSettingsResult | void>;
};

/**
 * Saves the whole settings of a year's tax adjustment document. A refusal of the settings
 * themselves (one sentence per line) is handed back for the screen to list beside the form,
 * instead of raised as a toast. With `expectedUpdatedAt` the server also refuses a save over
 * settings that someone else has saved since.
 */
export const useSaveTaxAdjustmentDocumentSettings = (): UseSaveTaxAdjustmentDocumentSettings => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `saveTaxAdjustmentDocumentSettings-${variables.year}`,
    loadingMessage: t('Saving the tax adjustment document settings'),
    errorMessage: t('Error saving the tax adjustment document settings'),
    select: (data): SaveTaxAdjustmentDocumentSettingsResult => ({
      saved: data.saveTaxAdjustmentDocumentSettings,
      refusal: null,
    }),
    refusal: (error): SaveTaxAdjustmentDocumentSettingsResult | undefined => {
      const refused = error.graphQLErrors.filter(
        graphQLError => graphQLError.extensions?.['code'] === 'BAD_USER_INPUT',
      );
      if (refused.length === 0) {
        return undefined;
      }
      return { saved: null, refusal: refused.map(graphQLError => graphQLError.message) };
    },
    successToast: { description: t('Tax adjustment document settings saved') },
  });

  return { fetching, saveTaxAdjustmentDocumentSettings: execute };
};
