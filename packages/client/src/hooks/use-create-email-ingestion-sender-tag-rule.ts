import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseCreateEmailIngestionSenderTagRuleMutation } from '../relay/__generated__/UseCreateEmailIngestionSenderTagRuleMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseCreateEmailIngestionSenderTagRuleMutation> = graphql`
  mutation UseCreateEmailIngestionSenderTagRuleMutation(
    $input: CreateEmailIngestionSenderTagRuleInput!
  ) {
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
  UseCreateEmailIngestionSenderTagRuleMutation['response']['createEmailIngestionSenderTagRule'],
  { __typename: 'EmailIngestionSenderTagRule' }
>;

type UseCreateEmailIngestionSenderTagRule = {
  fetching: boolean;
  createSenderTagRule: (
    variables: UseCreateEmailIngestionSenderTagRuleMutation['variables'],
  ) => Promise<CreatedRule | void>;
};

export const useCreateEmailIngestionSenderTagRule = (): UseCreateEmailIngestionSenderTagRule => {
  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables =>
      `createEmailIngestionSenderTagRule-${variables.input.senderEmail}-${variables.input.tagId}`,
    loadingMessage: t('Adding sender tag rule'),
    errorMessage: variables =>
      t('Error adding a tag rule for {senderEmail}', { senderEmail: variables.input.senderEmail }),
    commonErrorPath: 'createEmailIngestionSenderTagRule',
    select: data => data.createEmailIngestionSenderTagRule,
    successToast: (_result, variables) => ({
      description: t('Mail from {senderEmail} will be tagged', {
        senderEmail: variables.input.senderEmail,
      }),
    }),
  });

  return { fetching, createSenderTagRule: execute };
};
