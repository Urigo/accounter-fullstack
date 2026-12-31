import { graphql } from 'react-relay';
import { NewDocumentsList } from '../components/common/new-documents-list.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseSyncGreenInvoiceDocumentsMutation } from '../relay/__generated__/UseSyncGreenInvoiceDocumentsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseSyncGreenInvoiceDocumentsMutation> = graphql`
  mutation UseSyncGreenInvoiceDocumentsMutation($ownerId: UUID!) {
    syncGreenInvoiceDocuments(ownerId: $ownerId) {
      id
      charge {
        id
        userDescription
        counterparty {
          id
          name
        }
      }
    }
  }
`;

type SyncGreenInvoiceDocuments =
  UseSyncGreenInvoiceDocumentsMutation['response']['syncGreenInvoiceDocuments'];

type UseSyncGreenInvoiceDocuments = {
  fetching: boolean;
  syncGreenInvoiceDocuments: (
    variables: UseSyncGreenInvoiceDocumentsMutation['variables'],
  ) => Promise<SyncGreenInvoiceDocuments | void>;
};

const NOTIFICATION_ID = 'sync-green-invoice-documents';

export const useSyncGreenInvoiceDocuments = (): UseSyncGreenInvoiceDocuments => {
  // TODO: add authentication
  // TODO: add local data update method after change

  const { fetching, execute } = useApiMutation({
    mutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: NOTIFICATION_ID,
    loadingMessage: t('Syncing Documents'),
    errorMessage: variables =>
      t('Error syncing documents owned by [{ownerId}]', { ownerId: variables.ownerId }),
    select: data => data.syncGreenInvoiceDocuments,
    // The list of new documents stays up until dismissed; "nothing new" can time out on its own.
    successToast: documents =>
      documents.length > 0
        ? {
            description: NewDocumentsList({ data: documents }),
            duration: Infinity,
            closeButton: true,
          }
        : { description: t('No new documents found'), duration: 5000, closeButton: false },
  });

  return {
    fetching,
    syncGreenInvoiceDocuments: execute,
  };
};
