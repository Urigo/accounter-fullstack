import { useCallback, useMemo, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { AccounterBarSpinner } from '@/components/ui/accounter-spinner.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog.js';
import type { StartDiscussionInput } from '../../../gql/schema-types.js';
import { useStartDiscussion } from '../../../hooks/use-start-discussion.js';
import { t } from '../../../i18n/index.js';
import type { StartChargeDiscussionDialogQuery } from '../../../relay/__generated__/StartChargeDiscussionDialogQuery.graphql.js';
import { useFormQuery } from '../../../relay/form-query.js';
import { notifyDiscussionsChanged } from './discussion-changes.js';
import { DiscussionComposer } from './discussion-composer.js';
import {
  chargeOnlyItems,
  documentItemKey,
  transactionItemKey,
  type DiscussionItemOption,
} from './discussion-items.js';
import { documentItemLabel, transactionItemLabel } from './discussion-view.js';

const startChargeDiscussionDialogQuery = graphql`
  query StartChargeDiscussionDialogQuery($chargeId: UUID!) {
    charge(chargeId: $chargeId) {
      id
      ownerId
      additionalDocuments {
        id
        documentType
        ... on FinancialDocument {
          serialNumber
          date
        }
        ... on Unprocessed {
          serialNumber
          date
        }
      }
      transactions {
        id
        eventDate
        sourceDescription
        amount {
          formatted
        }
      }
    }
  }
`;

type Charge = StartChargeDiscussionDialogQuery['response']['charge'];

/**
 * What a discussion can be started on: the charge first, then its documents and its transactions,
 * named as the charge's Discussions section names them.
 */
export function startDiscussionItemsOf(charge: Charge): DiscussionItemOption[] {
  const options = chargeOnlyItems(charge.id);
  for (const document of charge.additionalDocuments) {
    options.push({
      key: documentItemKey(document.id),
      label:
        documentItemLabel({
          documentType: document.documentType,
          serialNumber: 'serialNumber' in document ? document.serialNumber : null,
          date: 'date' in document ? document.date : null,
        }) || t('Document'),
      item: { documentId: document.id },
    });
  }
  for (const transaction of charge.transactions) {
    options.push({
      key: transactionItemKey(transaction.id),
      label: transactionItemLabel({
        eventDate: transaction.eventDate,
        amountFormatted: transaction.amount.formatted,
        sourceDescription: transaction.sourceDescription,
      }),
      item: { transactionId: transaction.id },
    });
  }
  return options;
}

function StartChargeDiscussionBody({
  chargeId,
  onStarted,
}: {
  chargeId: string;
  onStarted: () => void;
}): ReactElement {
  const { data, fetching, error } = useFormQuery<StartChargeDiscussionDialogQuery>(
    startChargeDiscussionDialogQuery,
    { chargeId },
  );
  const charge = data?.charge;
  const items = useMemo(() => (charge ? startDiscussionItemsOf(charge) : []), [charge]);
  const { startDiscussion } = useStartDiscussion();

  const start = useCallback(
    async (input: StartDiscussionInput): Promise<boolean> => {
      const started = await startDiscussion({ input });
      if (!started) {
        return false;
      }
      notifyDiscussionsChanged();
      onStarted();
      return true;
    },
    [startDiscussion, onStarted],
  );

  if (charge) {
    return <DiscussionComposer businessId={charge.ownerId} items={items} onStart={start} />;
  }
  if (fetching || !error) {
    return <AccounterBarSpinner className="my-3 self-center text-gray-900" />;
  }
  return (
    <p className="py-2 text-sm text-destructive" role="alert">
      {t('Could not load this charge.')}
    </p>
  );
}

type Props = {
  /** The charge to start a discussion on; null keeps the dialog closed. */
  chargeId: string | null;
  onClose: () => void;
  /**
   * Called once a discussion was started, after the dialog closed: the screen reads the charge
   * again, so its counter and its Discussions section show the new discussion.
   */
  onStarted: () => void;
};

/**
 * Starts a discussion on a charge, or on one of its documents or transactions, from the charge's
 * actions menu. A charge's Discussions section shows only once it has a discussion, so this is
 * where the first one is started. Nothing is fetched until the dialog opens.
 */
export function StartChargeDiscussionDialog({ chargeId, onClose, onStarted }: Props): ReactElement {
  const started = useCallback(() => {
    onClose();
    onStarted();
  }, [onClose, onStarted]);

  return (
    <Dialog open={!!chargeId} onOpenChange={open => !open && onClose()}>
      <DialogContent
        className="max-h-[85vh] overflow-y-auto sm:max-w-2xl"
        onClick={event => event.stopPropagation()}
      >
        <DialogHeader>
          <DialogTitle>{t('Start a discussion')}</DialogTitle>
          <DialogDescription>
            {t(
              'A note on this charge, or an issue to resolve. Pick a document or a transaction to start it on one of them.',
            )}
          </DialogDescription>
        </DialogHeader>
        {chargeId && (
          <StartChargeDiscussionBody key={chargeId} chargeId={chargeId} onStarted={started} />
        )}
      </DialogContent>
    </Dialog>
  );
}
