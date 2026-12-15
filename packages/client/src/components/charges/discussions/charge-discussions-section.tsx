import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { useQuery } from 'urql';
import { AccounterBarSpinner } from '@/components/ui/accounter-spinner.js';
import { Button } from '@/components/ui/button.js';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs.js';
import {
  ChargeDiscussionsDocument,
  type ChargeDiscussionsQuery,
  type DiscussionKind,
  type ReplyToDiscussionInput,
  type StartDiscussionInput,
} from '../../../gql/graphql.js';
import { useEditDiscussionMessage } from '../../../hooks/use-edit-discussion-message.js';
import { useRemoveDiscussionMessage } from '../../../hooks/use-remove-discussion-message.js';
import { useReopenDiscussion } from '../../../hooks/use-reopen-discussion.js';
import { useReplyToDiscussion } from '../../../hooks/use-reply-to-discussion.js';
import { useResolveDiscussion } from '../../../hooks/use-resolve-discussion.js';
import { useSetDiscussionKind } from '../../../hooks/use-set-discussion-kind.js';
import { useStartDiscussion } from '../../../hooks/use-start-discussion.js';
import type { DiscussionActions } from './discussion-actions.js';
import { DiscussionComposer } from './discussion-composer.js';
import { discussionItemKeyOf, type DiscussionItemOption } from './discussion-items.js';
import { DiscussionReplyBox } from './discussion-reply-box.js';
import { DiscussionView } from './discussion-view.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query ChargeDiscussions($chargeId: UUID!) {
    charge(chargeId: $chargeId) {
      id
      discussions {
        id
        isOpen
        onCharge {
          id
        }
        onDocument {
          id
        }
        onTransaction {
          id
        }
        ...DiscussionViewFields
      }
    }
  }
`;

type DiscussionItem = ChargeDiscussionsQuery['charge']['discussions'][number];

export type ChargeDiscussionsSummary = {
  /** Every discussion the charge shows: its own, and those on its documents and transactions. */
  total: number;
  /** How many of them are open issues. */
  open: number;
};

type Props = {
  chargeId: string;
  /** The business that owns the charge: whose members can be mentioned. */
  businessId: string;
  /** From the charge's details (`discussionSummary`): decides whether there is anything to fetch. */
  summary: ChargeDiscussionsSummary;
  /** What a discussion can be started on: the charge first, then its documents and transactions. */
  items: readonly DiscussionItemOption[];
  /**
   * The key of the item (one of `items`) to show the discussions of, when a counter on a document
   * or transaction row opened the section: only its discussions are listed, and the composer
   * starts on it. Null shows every discussion of the charge.
   */
  itemKey?: string | null;
  /** Shows every discussion of the charge again. */
  onClearItem?: () => void;
  /** Called after a discussion was started or answered: the charge's details are read again. */
  onChange: () => void;
};

type Tab = 'open' | 'all';

function DiscussionList({
  businessId,
  discussions,
  empty,
  onReply,
  actions,
}: {
  businessId: string;
  discussions: readonly DiscussionItem[];
  empty: string;
  onReply: (input: ReplyToDiscussionInput) => Promise<boolean>;
  actions: DiscussionActions;
}): ReactElement {
  if (discussions.length === 0) {
    return <p className="py-2 text-sm text-muted-foreground">{empty}</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      {discussions.map(discussion => (
        <DiscussionView key={discussion.id} data={discussion} actions={actions}>
          <DiscussionReplyBox
            businessId={businessId}
            discussionId={discussion.id}
            onReply={onReply}
          />
        </DiscussionView>
      ))}
    </div>
  );
}

/**
 * The discussions of a charge (F1): its own, and those on the documents and transactions it holds,
 * each naming its item, with a composer to start one and a reply box under each. "Open" lists the
 * open issues; "All" lists every discussion, open issues first.
 *
 * The composer is always there. The discussions are fetched only when the charge's summary says
 * there are some, so expanding a charge with none sends no request. They are fetched again when
 * the summary changes (a discussion was started, here or elsewhere) and after any change made
 * here: a reply, an edit or a removal change no count, and the rest may leave it as it was.
 * Resolve, reopen, change the kind, edit and remove show on each discussion and message where the
 * API allows them.
 */
export function ChargeDiscussionsSection({
  chargeId,
  businessId,
  summary,
  items,
  itemKey = null,
  onClearItem,
  onChange,
}: Props): ReactElement {
  const hasDiscussions = summary.total > 0;
  const [{ data, fetching, error }, refetch] = useQuery({
    query: ChargeDiscussionsDocument,
    variables: { chargeId },
    pause: !hasDiscussions,
  });
  const allDiscussions = data?.charge.discussions;
  const discussions = useMemo(
    () =>
      itemKey
        ? allDiscussions?.filter(discussion => discussionItemKeyOf(discussion) === itemKey)
        : allDiscussions,
    [allDiscussions, itemKey],
  );
  const [tab, setTab] = useState<Tab>(summary.open > 0 ? 'open' : 'all');
  // Pressing the counter of another item shows that item's open issues, if it has any, and its
  // notes and resolved issues otherwise. Set while rendering, so the list renders once with it.
  const [shownItemKey, setShownItemKey] = useState(itemKey);
  if (shownItemKey !== itemKey) {
    setShownItemKey(itemKey);
    if (itemKey) {
      setTab(discussions?.some(discussion => discussion.isOpen) ? 'open' : 'all');
    }
  }
  const { startDiscussion } = useStartDiscussion();
  const { replyToDiscussion } = useReplyToDiscussion();
  const { resolveDiscussion } = useResolveDiscussion();
  const { reopenDiscussion } = useReopenDiscussion();
  const { setDiscussionKind } = useSetDiscussionKind();
  const { editDiscussionMessage } = useEditDiscussionMessage();
  const { removeDiscussionMessage } = useRemoveDiscussionMessage();

  // The summary arrives with the charge's details, which are read again after every change to
  // the charge. A different count means the discussions changed: read them again.
  const summaryKey = `${summary.total}:${summary.open}`;
  const lastSummaryKey = useRef(summaryKey);
  useEffect(() => {
    if (lastSummaryKey.current === summaryKey) {
      return;
    }
    lastSummaryKey.current = summaryKey;
    if (hasDiscussions) {
      refetch({ requestPolicy: 'network-only' });
    }
  }, [summaryKey, hasDiscussions, refetch]);

  // A new discussion adds one to the count, so the details being read again brings it in.
  const start = useCallback(
    async (input: StartDiscussionInput): Promise<boolean> => {
      const started = await startDiscussion({ input });
      if (!started) {
        return false;
      }
      onChange();
      return true;
    },
    [startDiscussion, onChange],
  );

  // A reply changes no count, so the discussions are read again here.
  const reply = useCallback(
    async (input: ReplyToDiscussionInput): Promise<boolean> => {
      const replied = await replyToDiscussion({ input });
      if (!replied) {
        return false;
      }
      refetch({ requestPolicy: 'network-only' });
      onChange();
      return true;
    },
    [replyToDiscussion, refetch, onChange],
  );

  // Resolving, reopening and changing the kind move the open count, which the charge's details
  // carry; editing and removing move none. Either way the discussions are read again here, since
  // a change can leave the counts as they were (a resolved issue turned into a note), and the
  // charge's details are read again for the counts that did move.
  const actions = useMemo<DiscussionActions>(() => {
    const changed = (done: unknown): boolean => {
      if (!done) {
        return false;
      }
      refetch({ requestPolicy: 'network-only' });
      onChange();
      return true;
    };
    return {
      businessId,
      onResolve: async discussionId => changed(await resolveDiscussion({ discussionId })),
      onReopen: async discussionId => changed(await reopenDiscussion({ discussionId })),
      onSetKind: async (discussionId: string, kind: DiscussionKind) =>
        changed(await setDiscussionKind({ discussionId, kind })),
      onEditMessage: async (messageId, content) =>
        changed(await editDiscussionMessage({ messageId, content })),
      onRemoveMessage: async messageId => changed(await removeDiscussionMessage({ messageId })),
    };
  }, [
    businessId,
    refetch,
    onChange,
    resolveDiscussion,
    reopenDiscussion,
    setDiscussionKind,
    editDiscussionMessage,
    removeDiscussionMessage,
  ]);

  let list: ReactElement | null = null;
  if (hasDiscussions && discussions) {
    const open = discussions.filter(discussion => discussion.isOpen);
    // Open issues first; the rest in the server's order, oldest first.
    const all = [...open, ...discussions.filter(discussion => !discussion.isOpen)];
    list = (
      <Tabs value={tab} onValueChange={value => setTab(value as Tab)}>
        <TabsList>
          <TabsTrigger value="open">Open ({open.length})</TabsTrigger>
          <TabsTrigger value="all">All ({all.length})</TabsTrigger>
        </TabsList>
        <TabsContent value="open">
          <DiscussionList
            businessId={businessId}
            discussions={open}
            empty={itemKey ? 'No open issues on this item.' : 'No open issues on this charge.'}
            onReply={reply}
            actions={actions}
          />
        </TabsContent>
        <TabsContent value="all">
          <DiscussionList
            businessId={businessId}
            discussions={all}
            empty={itemKey ? 'No discussions on this item.' : 'No discussions on this charge.'}
            onReply={reply}
            actions={actions}
          />
        </TabsContent>
      </Tabs>
    );
  } else if (hasDiscussions) {
    list =
      fetching || !error ? (
        <AccounterBarSpinner className="my-3 self-center text-gray-900" />
      ) : (
        <p className="py-2 text-sm text-destructive" role="alert">
          Could not load the discussions of this charge.
        </p>
      );
  }

  const shownItem = itemKey ? items.find(option => option.key === itemKey) : undefined;
  return (
    <div className="flex flex-col gap-4" data-charge-discussions>
      <DiscussionComposer
        businessId={businessId}
        items={items}
        preferredItemKey={itemKey}
        onStart={start}
      />
      {itemKey && (
        <div className="flex flex-wrap items-center gap-2 text-sm" data-discussions-item-filter>
          <span>
            Showing the discussions on <strong>{shownItem?.label ?? 'this item'}</strong>
          </span>
          <Button type="button" variant="outline" size="sm" onClick={onClearItem}>
            Show all
          </Button>
        </div>
      )}
      {list}
    </div>
  );
}
