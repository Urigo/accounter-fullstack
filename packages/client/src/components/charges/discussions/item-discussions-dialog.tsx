import { useCallback, useState, type ReactElement } from 'react';
import { useQuery } from 'urql';
import { AccounterBarSpinner } from '@/components/ui/accounter-spinner.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog.js';
import {
  DocumentDiscussionsDocument,
  TransactionDiscussionsDocument,
  type DiscussionItemInput,
  type StartDiscussionInput,
} from '../../../gql/graphql.js';
import { useStartDiscussion } from '../../../hooks/use-start-discussion.js';
import { t } from '../../../i18n/index.js';
import { notifyDiscussionsChanged } from './discussion-changes.js';
import { DiscussionComposer } from './discussion-composer.js';
import { DiscussionTabs, type DiscussionsTab, type TabbedDiscussion } from './discussion-tabs.js';
import { documentItemLabel, transactionItemLabel } from './discussion-view.js';
import { useDiscussionActions } from './use-discussion-actions.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query DocumentDiscussions($documentId: UUID!) {
    documentById(documentId: $documentId) {
      id
      ownerId
      documentType
      ... on FinancialDocument {
        serialNumber
        date
      }
      ... on Unprocessed {
        serialNumber
        date
      }
      discussions {
        id
        isOpen
        ...DiscussionViewFields
      }
    }
  }
`;

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query TransactionDiscussions($transactionIds: [UUID!]!) {
    transactionsByIDs(transactionIDs: $transactionIds) {
      id
      ownerId
      eventDate
      sourceDescription
      amount {
        formatted
      }
      discussions {
        id
        isOpen
        ...DiscussionViewFields
      }
    }
  }
`;

/** The document or transaction whose discussions the dialog shows. */
export type DiscussionTarget = { kind: 'document' | 'transaction'; id: string };

type PanelProps = {
  /** What a new discussion is started on. */
  item: DiscussionItemInput;
  /** Names the item in the dialog's title and the composer. */
  label: string;
  /** The business that owns the item: whose members can be mentioned. */
  businessId: string;
  discussions: readonly TabbedDiscussion[];
  /** Reads the item's discussions again. */
  refetch: () => void;
  /** Called after any change, so the screen reads the row's counter again. */
  onChange: () => void;
};

function ItemDiscussionsPanel({
  item,
  label,
  businessId,
  discussions,
  refetch,
  onChange,
}: PanelProps): ReactElement {
  // An item with open issues opens on them; one with only notes and resolved issues on all.
  const [tab, setTab] = useState<DiscussionsTab>(
    discussions.some(discussion => discussion.isOpen) ? 'open' : 'all',
  );
  const { startDiscussion } = useStartDiscussion();

  // Any change may move the item's counts, which the screen reads again with its rows; the
  // discussions shown are read again here.
  const changed = useCallback(() => {
    refetch();
    onChange();
  }, [refetch, onChange]);
  const { reply, actions } = useDiscussionActions({ businessId, onChanged: changed });

  const start = useCallback(
    async (input: StartDiscussionInput): Promise<boolean> => {
      const started = await startDiscussion({ input });
      if (!started) {
        return false;
      }
      notifyDiscussionsChanged();
      changed();
      // The new discussion is a note or an open issue; show it either way.
      setTab('all');
      return true;
    },
    [startDiscussion, changed],
  );

  return (
    <div className="flex flex-col gap-4" data-item-discussions>
      <p className="text-sm text-muted-foreground">
        {t('On')} <strong>{label}</strong>
      </p>
      <DiscussionComposer
        businessId={businessId}
        items={[{ key: 'item', label, item }]}
        fixedItem
        onStart={start}
      />
      {discussions.length > 0 && (
        <DiscussionTabs
          businessId={businessId}
          discussions={discussions}
          scope={t('this item')}
          tab={tab}
          onTabChange={setTab}
          onReply={reply}
          actions={actions}
        />
      )}
    </div>
  );
}

type Loaded = {
  label: string;
  item: DiscussionItemInput;
  businessId: string;
  discussions: readonly TabbedDiscussion[];
};

/** Fetches the discussions of the target, from the moment the dialog opens. */
function useTargetDiscussions(target: DiscussionTarget): {
  loaded: Loaded | null;
  fetching: boolean;
  error: boolean;
  refetch: () => void;
} {
  const isDocument = target.kind === 'document';
  const [documentResult, refetchDocument] = useQuery({
    query: DocumentDiscussionsDocument,
    variables: { documentId: target.id },
    pause: !isDocument,
    requestPolicy: 'network-only',
  });
  const [transactionResult, refetchTransaction] = useQuery({
    query: TransactionDiscussionsDocument,
    variables: { transactionIds: [target.id] },
    pause: isDocument,
    requestPolicy: 'network-only',
  });

  const refetch = useCallback(() => {
    if (isDocument) {
      refetchDocument({ requestPolicy: 'network-only' });
    } else {
      refetchTransaction({ requestPolicy: 'network-only' });
    }
  }, [isDocument, refetchDocument, refetchTransaction]);

  const result = isDocument ? documentResult : transactionResult;
  let loaded: Loaded | null = null;
  const document = documentResult.data?.documentById;
  const transaction = transactionResult.data?.transactionsByIDs[0];
  if (isDocument && document) {
    loaded = {
      label:
        documentItemLabel({
          documentType: document.documentType,
          serialNumber: 'serialNumber' in document ? document.serialNumber : null,
          date: 'date' in document ? document.date : null,
        }) || t('Document'),
      item: { documentId: document.id },
      businessId: document.ownerId,
      discussions: document.discussions,
    };
  } else if (!isDocument && transaction) {
    loaded = {
      label: transactionItemLabel({
        eventDate: transaction.eventDate,
        amountFormatted: transaction.amount.formatted,
        sourceDescription: transaction.sourceDescription,
      }),
      item: { transactionId: transaction.id },
      businessId: transaction.ownerId,
      discussions: transaction.discussions,
    };
  }
  return { loaded, fetching: result.fetching, error: !!result.error, refetch };
}

function ItemDiscussionsBody({
  target,
  onChange,
}: {
  target: DiscussionTarget;
  onChange: () => void;
}): ReactElement {
  const { loaded, fetching, error, refetch } = useTargetDiscussions(target);
  if (loaded) {
    return <ItemDiscussionsPanel {...loaded} refetch={refetch} onChange={onChange} />;
  }
  if (fetching || !error) {
    return <AccounterBarSpinner className="my-3 self-center text-gray-900" />;
  }
  return (
    <p className="py-2 text-sm text-destructive" role="alert">
      {target.kind === 'transaction'
        ? t('Could not load the discussions of this transaction.')
        : t('Could not load the discussions of this document.')}
    </p>
  );
}

type Props = {
  /** The item to show the discussions of; null keeps the dialog closed. */
  target: DiscussionTarget | null;
  onClose: () => void;
  /**
   * Called after any change to the item's discussions: the screen reads the row's counter again,
   * through the path it already has for its own edits.
   */
  onChange: () => void;
};

/**
 * The discussions of one document or transaction, with a composer fixed to it: where a table of
 * documents or transactions is shown outside a charge's details there is no Discussions section,
 * and a document in no charge has none at all. Nothing is fetched until it opens. Starting and
 * answering discussions and the actions on them are those of the charge's section.
 */
export function ItemDiscussionsDialog({ target, onClose, onChange }: Props): ReactElement {
  return (
    <Dialog open={!!target} onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('Discussions')}</DialogTitle>
          <DialogDescription>
            {target?.kind === 'transaction'
              ? t('Notes and issues on this transaction.')
              : t('Notes and issues on this document.')}
          </DialogDescription>
        </DialogHeader>
        {target && (
          <ItemDiscussionsBody
            key={`${target.kind}:${target.id}`}
            target={target}
            onChange={onChange}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
