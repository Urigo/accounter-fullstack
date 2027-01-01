import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseUpdateFundRegistrationMutation } from '../relay/__generated__/UseUpdateFundRegistrationMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseUpdateFundRegistrationMutation> = graphql`
  mutation UseUpdateFundRegistrationMutation($fundId: UUID!, $input: FundRegistrationInput!) {
    updateFundRegistration(fundId: $fundId, input: $input) {
      id
      authorityCode
      managingCompanyNumber
    }
  }
`;

/** Saves the numbers the uniform pension file names a fund by (owner only). */
export function useUpdateFundRegistration(): {
  fetching: boolean;
  /** Resolves to true when the server accepted the numbers. */
  execute: (variables: UseUpdateFundRegistrationMutation['variables']) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `updateFundRegistration-${variables.fundId}`,
    loadingMessage: t('Saving the numbers of the fund'),
    errorMessage: t('Error saving the numbers of the fund'),
    select: (): true => true,
    successToast: { description: t('The numbers of the fund were saved') },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}
