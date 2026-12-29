import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import type { ResponseError } from '../helpers/response-error.js';
import { t } from '../i18n/index.js';
import type { UseGenerateApiKeyMutation } from '../relay/__generated__/UseGenerateApiKeyMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseGenerateApiKeyMutation> = graphql`
  mutation UseGenerateApiKeyMutation($name: String!, $roleId: String!, $expiresInDays: Int!) {
    generateApiKey(name: $name, roleId: $roleId, expiresInDays: $expiresInDays) {
      apiKey
      record {
        id
        name
        roleId
        hint
        expiresAt
        lastUsedAt
        createdAt
      }
    }
  }
`;

type UseGenerateApiKey = {
  fetching: boolean;
  error: ResponseError | undefined;
  generateApiKey: (
    input: UseGenerateApiKeyMutation['variables'],
  ) => Promise<UseGenerateApiKeyMutation['response']['generateApiKey'] | void>;
};

const NOTIFICATION_ID = 'generateApiKey';

export const useGenerateApiKey = (): UseGenerateApiKey => {
  const { fetching, error, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Generating API key'),
    errorMessage: t('Error generating API key'),
    select: data => data.generateApiKey,
    successToast: { description: t('API key generated successfully') },
    errorToast: { duration: 10_000 },
  });

  return {
    fetching,
    error,
    generateApiKey: execute,
  };
};
