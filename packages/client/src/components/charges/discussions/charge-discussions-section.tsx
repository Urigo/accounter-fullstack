import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { useQuery } from 'urql';
import { AccounterBarSpinner } from '@/components/ui/accounter-spinner.js';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs.js';
import {
  ChargeDiscussionsDocument,
  type ChargeDiscussionsQuery,
  type ReplyToDiscussionInput,
  type StartDiscussionInput,
} from '../../../gql/graphql.js';
import { useReplyToDiscussion } from '../../../hooks/use-reply-to-discussion.js';
import { useStartDiscussion } from '../../../hooks/use-start-discussion.js';
import { DiscussionComposer } from './discussion-composer.js';
import type { DiscussionItemOption } from './discussion-items.js';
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
  /** Called after a discussion was started or answered: the charge's details are read again. */
  onChange: () => void;
};

type Tab = 'open' | 'all';

function DiscussionList({
  businessId,
  discussions,
  empty,
  onReply,
}: {
  businessId: string;
  discussions: readonly DiscussionItem[];
  empty: string;
  onReply: (input: ReplyToDiscussionInput) => Promise<boolean>;
}): ReactElement {
  if (discussions.length === 0) {
    return <p className="py-2 text-sm text-muted-foreground">{empty}</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      {discussions.map(discussion => (
        <DiscussionView key={discussion.id} data={discussion}>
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
 * the summary changes (a discussion was started, here or elsewhere) and after a reply, which
 * changes no count.
 */
export function ChargeDiscussionsSection({
  chargeId,
  businessId,
  summary,
  items,
  onChange,
}: Props): ReactElement {
  const hasDiscussions = summary.total > 0;
  const [{ data, fetching, error }, refetch] = useQuery({
    query: ChargeDiscussionsDocument,
    variables: { chargeId },
    pause: !hasDiscussions,
  });
  const [tab, setTab] = useState<Tab>(summary.open > 0 ? 'open' : 'all');
  const { startDiscussion } = useStartDiscussion();
  const { replyToDiscussion } = useReplyToDiscussion();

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

  const discussions = data?.charge.discussions;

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
            empty="No open issues on this charge."
            onReply={reply}
          />
        </TabsContent>
        <TabsContent value="all">
          <DiscussionList
            businessId={businessId}
            discussions={all}
            empty="No discussions on this charge."
            onReply={reply}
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

  return (
    <div className="flex flex-col gap-4" data-charge-discussions>
      <DiscussionComposer businessId={businessId} items={items} onStart={start} />
      {list}
    </div>
  );
}
