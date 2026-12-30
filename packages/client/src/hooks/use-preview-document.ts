import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UsePreviewDocumentMutation } from '../relay/__generated__/UsePreviewDocumentMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UsePreviewDocumentMutation> = graphql`
  mutation UsePreviewDocumentMutation($input: DocumentIssueInput!) {
    previewDocument(input: $input)
  }
`;

type PreviewDocument = UsePreviewDocumentMutation['response']['previewDocument'];

type UsePreviewDocument = {
  fetching: boolean;
  previewDocument: (
    variables: UsePreviewDocumentMutation['variables'],
  ) => Promise<PreviewDocument | void>;
};

const NOTIFICATION_ID = 'previewDocument';

export const usePreviewDocument = (): UsePreviewDocument => {
  // TODO: add authentication
  // TODO: add local caching/optimization if needed

  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Generating document preview...'),
    errorMessage: t('Error generating document preview'),
    commonErrorPath: 'previewDocument',
    select: data => data.previewDocument,
    successToast: { description: t('Document preview generated'), duration: 3000 },
  });

  return {
    fetching,
    previewDocument: execute,
  };
};
