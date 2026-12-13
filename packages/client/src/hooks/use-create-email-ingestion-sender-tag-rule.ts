import {
  CreateEmailIngestionSenderTagRuleDocument,
  type CreateEmailIngestionSenderTagRuleMutation,
  type CreateEmailIngestionSenderTagRuleMutationVariables,
} from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation CreateEmailIngestionSenderTagRule($input: CreateEmailIngestionSenderTagRuleInput!) {
    createEmailIngestionSenderTagRule(input: $input) {
      __typename
      ... on EmailIngestionSenderTagRule {
        id
      }
      ... on CommonError {
        message
      }
    }
  }
`;

type CreatedRule = Extract<
  CreateEmailIngestionSenderTagRuleMutation['createEmailIngestionSenderTagRule'],
  { __typename: 'EmailIngestionSenderTagRule' }
>;

type UseCreateEmailIngestionSenderTagRule = {
  fetching: boolean;
  createSenderTagRule: (
    variables: CreateEmailIngestionSenderTagRuleMutationVariables,
  ) => Promise<CreatedRule | void>;
};

export const useCreateEmailIngestionSenderTagRule = (): UseCreateEmailIngestionSenderTagRule => {
  const { fetching, execute } = useApiMutation({
    document: CreateEmailIngestionSenderTagRuleDocument,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables =>
      `createEmailIngestionSenderTagRule-${variables.input.senderEmail}-${variables.input.tagId}`,
    loadingMessage: 'Adding sender tag rule',
    errorMessage: variables => `Error adding a tag rule for ${variables.input.senderEmail}`,
    commonErrorPath: 'createEmailIngestionSenderTagRule',
    select: data => data.createEmailIngestionSenderTagRule,
    successToast: (_result, variables) => ({
      description: `Mail from ${variables.input.senderEmail} will be tagged`,
    }),
  });

  return { fetching, createSenderTagRule: execute };
};
