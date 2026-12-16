import { useEffect, useRef, useState, type ReactElement } from 'react';
import { useQuery } from 'urql';
import { AccounterBarSpinner } from '@/components/ui/accounter-spinner.js';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs.js';
import { ChargeDiscussionsDocument, type ChargeDiscussionsQuery } from '../../../gql/graphql.js';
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
  /** From the charge's details (`discussionSummary`): decides whether there is anything to fetch. */
  summary: ChargeDiscussionsSummary;
};

type Tab = 'open' | 'all';

function DiscussionList({
  discussions,
  empty,
}: {
  discussions: readonly DiscussionItem[];
  empty: string;
}): ReactElement {
  if (discussions.length === 0) {
    return <p className="py-2 text-sm text-muted-foreground">{empty}</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      {discussions.map(discussion => (
        <DiscussionView key={discussion.id} data={discussion} />
      ))}
    </div>
  );
}

/**
 * The discussions of a charge (F1): its own, and those on the documents and transactions it holds,
 * each naming its item. Read-only. "Open" lists the open issues; "All" lists every discussion,
 * open issues first.
 *
 * The discussions are fetched only when the charge's summary says there are some, so expanding a
 * charge with none sends no request; they are fetched again when the summary changes.
 */
export function ChargeDiscussionsSection({ chargeId, summary }: Props): ReactElement | null {
  const hasDiscussions = summary.total > 0;
  const [{ data, fetching, error }, refetch] = useQuery({
    query: ChargeDiscussionsDocument,
    variables: { chargeId },
    pause: !hasDiscussions,
  });
  const [tab, setTab] = useState<Tab>(summary.open > 0 ? 'open' : 'all');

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

  if (!hasDiscussions) {
    return null;
  }

  const discussions = data?.charge.discussions;
  if (!discussions) {
    if (error && !fetching) {
      return (
        <p className="py-2 text-sm text-destructive" role="alert">
          Could not load the discussions of this charge.
        </p>
      );
    }
    return <AccounterBarSpinner className="my-3 self-center text-gray-900" />;
  }

  const open = discussions.filter(discussion => discussion.isOpen);
  // Open issues first; the rest in the server's order, oldest first.
  const all = [...open, ...discussions.filter(discussion => !discussion.isOpen)];

  return (
    <Tabs value={tab} onValueChange={value => setTab(value as Tab)} data-charge-discussions>
      <TabsList>
        <TabsTrigger value="open">Open ({open.length})</TabsTrigger>
        <TabsTrigger value="all">All ({all.length})</TabsTrigger>
      </TabsList>
      <TabsContent value="open">
        <DiscussionList discussions={open} empty="No open issues on this charge." />
      </TabsContent>
      <TabsContent value="all">
        <DiscussionList discussions={all} empty="No discussions on this charge." />
      </TabsContent>
    </Tabs>
  );
}
