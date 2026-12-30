import { useState, type ReactElement, type ReactNode } from 'react';
import { Bot } from 'lucide-react';
import { Badge } from '@/components/ui/badge.js';
import {
  DiscussionContentState,
  DiscussionKind,
  DiscussionViewFieldsFragmentDoc,
  DocumentType,
  type DiscussionViewFieldsFragment,
} from '../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../gql/index.js';
import { getDocumentNameFromType } from '../../../helpers/documents.js';
import { dateLocale, ltr, t, tc } from '../../../i18n/index.js';
import {
  DiscussionActionsBar,
  MessageActions,
  MessageEditor,
  type DiscussionActions,
} from './discussion-actions.js';
import { DiscussionText } from './discussion-text.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment DiscussionViewFields on Discussion {
    id
    kind
    isOpen
    canChangeKind
    createdAt
    removedItemLabel
    onCharge {
      id
    }
    onDocument {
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
    onTransaction {
      id
      eventDate
      sourceDescription
      amount {
        formatted
      }
    }
    startedBy {
      userId
      name
      isFormerMember
    }
    resolvedAt
    resolvedBy {
      userId
      name
      isFormerMember
    }
    messages {
      id
      content
      contentState
      createdAt
      editedAt
      removedAt
      isMine
      byAssistant
      author {
        userId
        name
        isFormerMember
      }
    }
  }
`;

type Person = DiscussionViewFieldsFragment['startedBy'];
type Message = DiscussionViewFieldsFragment['messages'][number];

export function formatDiscussionDate(value: Date | string): string {
  return new Date(value).toLocaleString(dateLocale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function documentName(documentType: DocumentType | null | undefined): string {
  try {
    return getDocumentNameFromType(documentType ?? DocumentType.Unprocessed);
  } catch {
    return t('Document');
  }
}

/** How a document is named where an item is picked or shown: its type, number and date. */
export function documentItemLabel(document: {
  documentType?: DocumentType | null;
  serialNumber?: string | null;
  date?: string | null;
}): string {
  return [
    [documentName(document.documentType), document.serialNumber].filter(Boolean).join(' '),
    document.date,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** How a transaction is named where an item is picked or shown: its date, amount and source. */
export function transactionItemLabel(transaction: {
  eventDate?: string | null;
  amountFormatted?: string | null;
  sourceDescription?: string | null;
}): string {
  return [
    t('Transaction'),
    transaction.eventDate,
    transaction.amountFormatted && ltr(transaction.amountFormatted),
    transaction.sourceDescription,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** The label of a discussion that is on the charge itself. */
export const CHARGE_ITEM_LABEL = t('The charge');

/**
 * Which item a discussion is on, as the charge's details name it (F1): the charge itself, one of
 * its documents or transactions, or a document that was deleted, by the label the server kept
 * for it (L1).
 */
export function discussionItemLabel(discussion: DiscussionViewFieldsFragment): string {
  if (discussion.removedItemLabel) {
    return t('{label} (deleted)', { label: discussion.removedItemLabel });
  }
  const document = discussion.onDocument;
  if (document) {
    return documentItemLabel({
      documentType: document.documentType,
      serialNumber: 'serialNumber' in document ? document.serialNumber : null,
      date: 'date' in document ? document.date : null,
    });
  }
  const transaction = discussion.onTransaction;
  if (transaction) {
    return transactionItemLabel({
      eventDate: transaction.eventDate,
      amountFormatted: transaction.amount.formatted,
      sourceDescription: transaction.sourceDescription,
    });
  }
  return CHARGE_ITEM_LABEL;
}

function PersonName({ person }: { person: Person }): ReactElement {
  return (
    <span className="font-medium">
      {person.name}
      {person.isFormerMember && (
        <span className="font-normal text-muted-foreground"> {t('(former member)')}</span>
      )}
    </span>
  );
}

function MessageBody({ message }: { message: Message }): ReactElement {
  switch (message.contentState) {
    case DiscussionContentState.Removed:
      return (
        <p className="italic text-muted-foreground" data-message-removed>
          {t('This message was removed.')}
        </p>
      );
    case DiscussionContentState.Withheld:
      return (
        <p className="italic text-muted-foreground" data-message-withheld>
          {t('Written by an assistant. Its text is not shown to assistants.')}
        </p>
      );
    default:
      return <DiscussionText text={message.content ?? ''} />;
  }
}

function DiscussionMessageView({
  message,
  actions,
}: {
  message: Message;
  actions?: DiscussionActions;
}): ReactElement {
  const [editing, setEditing] = useState(false);

  return (
    <li className="flex flex-col gap-1" data-message-id={message.id}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <PersonName person={message.author} />
        {message.byAssistant && (
          <Badge variant="outline" className="gap-1" data-assistant-mark>
            <Bot className="size-3" />
            {t('via assistant')}
          </Badge>
        )}
        <span className="text-muted-foreground">{formatDiscussionDate(message.createdAt)}</span>
        {message.editedAt && !message.removedAt && (
          <span
            className="text-muted-foreground"
            title={t('Edited {date}', { date: formatDiscussionDate(message.editedAt) })}
            data-message-edited
          >
            {t('(edited)')}
          </span>
        )}
        {actions && (
          <MessageActions
            message={message}
            actions={actions}
            editing={editing}
            onEdit={() => setEditing(true)}
          />
        )}
      </div>
      <div className="text-sm">
        {actions && editing ? (
          <MessageEditor
            message={message}
            businessId={actions.businessId}
            onSave={actions.onEditMessage}
            onClose={() => setEditing(false)}
          />
        ) : (
          <MessageBody message={message} />
        )}
      </div>
    </li>
  );
}

type Props = {
  data: FragmentType<typeof DiscussionViewFieldsFragmentDoc>;
  /**
   * What the reader can do: resolve, reopen, change the kind, edit and remove. Each action shows
   * only where the API allows it. Without it, the discussion is read-only.
   */
  actions?: DiscussionActions;
  /** Shown under the messages: the reply box. */
  children?: ReactNode;
  /**
   * Shown across the top of the card, above the item: where the discussion is, for a list that
   * mixes discussions of many charges (the Discussions page). A charge's own section passes none.
   */
  context?: ReactNode;
};

/**
 * One discussion of a charge: the item it is on, its kind and state, who started it
 * and who resolved it, and its messages oldest first, with their "edited", "removed", withheld
 * and assistant marks. What the caller passes as children shows under the messages. With
 * `actions`, the reader can also act on it, where the API allows.
 */
export function DiscussionView({ data, actions, children, context }: Props): ReactElement {
  const discussion = getFragmentData(DiscussionViewFieldsFragmentDoc, data);
  const isIssue = discussion.kind === DiscussionKind.Issue;

  return (
    <article
      className="flex flex-col gap-3 overflow-hidden rounded-md border p-3"
      data-discussion-id={discussion.id}
    >
      {context}
      <header className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold" data-discussion-item>
            {discussionItemLabel(discussion)}
          </span>
          <Badge variant="secondary" data-discussion-kind>
            {isIssue ? tc('discussion', 'Issue') : t('Note')}
          </Badge>
          {isIssue &&
            (discussion.isOpen ? (
              <Badge
                variant="outline"
                className="border-amber-300 text-amber-800"
                data-discussion-state="open"
              >
                {t('Open')}
              </Badge>
            ) : (
              <Badge variant="outline" data-discussion-state="resolved">
                {tc('status', 'Resolved')}
              </Badge>
            ))}
          {actions && (
            <span className="ms-auto">
              <DiscussionActionsBar
                discussionId={discussion.id}
                discussion={discussion}
                actions={actions}
              />
            </span>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          {t('Started by')} <PersonName person={discussion.startedBy} />,{' '}
          {formatDiscussionDate(discussion.createdAt)}
          {isIssue && !discussion.isOpen && discussion.resolvedBy && discussion.resolvedAt && (
            <span data-discussion-resolved-by>
              {' '}
              · {t('Resolved by')} <PersonName person={discussion.resolvedBy} />,{' '}
              {formatDiscussionDate(discussion.resolvedAt)}
            </span>
          )}
        </p>
      </header>
      <ol className="flex flex-col gap-3 border-s-2 ps-3">
        {discussion.messages.map(message => (
          <DiscussionMessageView key={message.id} message={message} actions={actions} />
        ))}
      </ol>
      {children}
    </article>
  );
}
