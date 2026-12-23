import { useCallback, useRef } from 'react';
import {
  UpdateReport973ProfileDocument,
  type UpdateReport973ProfileMutation,
  type UpdateReport973ProfileMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation UpdateReport973Profile($year: Int!, $input: Report973ProfileInput!) {
    updateReport973Profile(year: $year, input: $input) {
      id
      updatedAt
      cellOverrides {
        cellId
        numberValue
        textValue
      }
      rndClassificationOverrides {
        chargeId
        taxCategoryId
        row
        location
        qualifying
      }
    }
  }
`;

/** What a save hands back that the page needs before the profile is read again */
export type SavedReport973Profile = {
  cellOverrides: readonly {
    cellId: string;
    numberValue?: number | null;
    textValue?: string | null;
  }[];
  /** Part D's classification overrides as stored; the whole list of the year */
  rndClassificationOverrides?: readonly {
    chargeId: string;
    taxCategoryId: string;
    row?: number | null;
    location?: string | null;
    qualifying?: boolean | null;
  }[];
};

type UseUpdateReport973Profile = {
  fetching: boolean;
  /**
   * Saves the given profile blocks; resolves to what the server stored once saved, or `null` when
   * it did not. `blockName` names what is saved in the notifications (e.g. "group figures"). A
   * failure is reported by the error toast, which carries the server's message.
   */
  updateReport973Profile: (
    variables: UpdateReport973ProfileMutationVariables,
    blockName: string,
  ) => Promise<SavedReport973Profile | null>;
};

/**
 * Saves blocks of the active business's form 973 profile. A block that is omitted is kept, a
 * provided one replaces the stored block and `null` clears it. `ownerId` is left out: the server
 * writes the active business's profile only.
 */
export const useUpdateReport973Profile = (): UseUpdateReport973Profile => {
  // Read by the notification callbacks, which only get the GraphQL variables
  const blockName = useRef('profile');
  const { fetching, execute } = useApiMutation<
    UpdateReport973ProfileMutation,
    UpdateReport973ProfileMutationVariables,
    undefined,
    SavedReport973Profile
  >({
    document: UpdateReport973ProfileDocument,
    notificationId: variables => `updateReport973Profile-${variables.year}-${blockName.current}`,
    loadingMessage: () => t('Saving the form 973 {current}', { current: blockName.current }),
    errorMessage: () => t('Error saving the form 973 {current}', { current: blockName.current }),
    select: data => data.updateReport973Profile,
    successToast: (_result, variables) => ({
      title: t('Saved'),
      description: t('Saved the form 973 {current} for {year}', {
        current: blockName.current,
        year: variables.year,
      }),
    }),
  });

  const updateReport973Profile = useCallback(
    async (variables: UpdateReport973ProfileMutationVariables, name: string) => {
      blockName.current = name;
      return (await execute(variables)) ?? null;
    },
    [execute],
  );

  return { fetching, updateReport973Profile };
};
