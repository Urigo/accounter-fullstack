import type { CombinedError } from 'urql';
import { GenerateApiKeyDocument, type GenerateApiKeyMutation } from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation GenerateApiKey($name: String!, $roleId: String!) {
    generateApiKey(name: $name, roleId: $roleId) {
      apiKey
      record {
        id
        name
        roleId
        lastUsedAt
        createdAt
      }
    }
  }
`;

type UseGenerateApiKey = {
  fetching: boolean;
  error: CombinedError | undefined;
  generateApiKey: (input: {
    name: string;
    roleId: string;
  }) => Promise<GenerateApiKeyMutation['generateApiKey'] | void>;
};

const NOTIFICATION_ID = 'generateApiKey';

export const useGenerateApiKey = (): UseGenerateApiKey => {
  const { fetching, error, execute } = useApiMutation({
    document: GenerateApiKeyDocument,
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
