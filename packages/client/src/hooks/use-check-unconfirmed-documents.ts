import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import { serverText } from '../i18n/server-text.js';
import type { UseCheckUnconfirmedDocumentsMutation } from '../relay/__generated__/UseCheckUnconfirmedDocumentsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';
import { notifyDocumentIssued } from './use-on-document-issued.js';

const mutation: MutationNode<UseCheckUnconfirmedDocumentsMutation> = graphql`
  mutation UseCheckUnconfirmedDocumentsMutation {
    checkUnconfirmedDocuments {
      saved {
        id
      }
      notIssuedCount
      unconfirmed
    }
  }
`;

type UseCheckUnconfirmedDocuments = {
  fetching: boolean;
  checkUnconfirmedDocuments: () => Promise<void>;
};

const savedText = (count: number): string =>
  count === 1
    ? t('1 document was issued, and is saved here now')
    : t('{count} documents were issued, and are saved here now', { count });

const notIssuedText = (count: number): string =>
  count === 1
    ? t('1 document was not issued, and can be issued again')
    : t('{count} documents were not issued, and can be issued again', { count });

/** Finds out in Green Invoice what became of the documents it did not confirm. Issues nothing. */
export const useCheckUnconfirmedDocuments = (): UseCheckUnconfirmedDocuments => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: 'check-unconfirmed-documents',
    loadingMessage: t('Looking for the documents in Green Invoice'),
    errorMessage: t('Error looking for the documents in Green Invoice'),
    select: data => data.checkUnconfirmedDocuments,
    successToast: ({ saved, notIssuedCount, unconfirmed }) => {
      const found = [
        ...(saved.length > 0 ? [savedText(saved.length)] : []),
        ...(notIssuedCount > 0 ? [notIssuedText(notIssuedCount)] : []),
      ];
      return {
        variant: unconfirmed.length > 0 ? 'warning' : 'success',
        title: unconfirmed.length > 0 ? t('Not everything is confirmed yet') : t('All confirmed'),
        description: [...found, ...unconfirmed.map(serverText)].join('\n'),
        descriptionClassName: 'whitespace-pre-line',
        closeButton: true,
        ...(unconfirmed.length > 0 ? { duration: 100_000 } : {}),
      };
    },
  });

  return {
    fetching,
    checkUnconfirmedDocuments: async () => {
      await execute({});
      // Also when it failed: some may have been saved before that
      notifyDocumentIssued();
    },
  };
};
