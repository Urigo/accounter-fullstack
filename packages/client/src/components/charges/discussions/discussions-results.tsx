import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { ArrowRight, Receipt, Unlink } from 'lucide-react';
import { Link } from 'react-router';
import { useQuery } from 'urql';
import { AccounterBarSpinner } from '@/components/ui/accounter-spinner.js';
import { Button } from '@/components/ui/button.js';
import {
  DiscussionsPageDocument,
  type DiscussionFilter,
  type DiscussionsPageQuery,
} from '../../../gql/graphql.js';
import type { ReplyToDiscussionInput } from '../../../gql/schema-types.js';
import { ltr, t } from '../../../i18n/index.js';
import { ROUTES } from '../../../router/routes.js';
import type { DiscussionActions } from './discussion-actions.js';
import { DiscussionReplyBox } from './discussion-reply-box.js';
import { DiscussionView } from './discussion-view.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query DiscussionsPage($filter: DiscussionFilter!, $first: Int!, $after: String) {
    discussions(filter: $filter, first: $first, after: $after) {
      totalCount
      pageInfo {
        hasNextPage
        endCursor
      }
      edges {
        cursor
        node {
          id
          isOpen
          charge {
            id
            ownerId
            userDescription
            minEventDate
            totalAmount {
              formatted
            }
            counterparty {
              id
              name
            }
          }
          onDocument {
            id
            ownerId
          }
          onTransaction {
            id
            ownerId
          }
          ...DiscussionViewFields
        }
      }
    }
  }
`;

/** How many discussions each request asks for; "Load more" asks for as many again. */
export const DISCUSSIONS_PAGE_SIZE = 20;

type Node = DiscussionsPageQuery['discussions']['edges'][number]['node'];

/** The business a discussion belongs to: that of its charge, or of the item it is on. */
export function discussionBusinessId(node: Node): string | null {
  return node.charge?.ownerId ?? node.onDocument?.ownerId ?? node.onTransaction?.ownerId ?? null;
}

type ChargeOfResult = NonNullable<Node['charge']>;

/** What names a charge on the strip: its counterparty, then its description, date and amount. */
export function chargeStripParts(charge: ChargeOfResult): { name: string; details: string } {
  return {
    name: charge.counterparty?.name ?? t('No counterparty'),
    details: [
      charge.userDescription,
      charge.minEventDate,
      charge.totalAmount && ltr(charge.totalAmount.formatted),
    ]
      .filter(Boolean)
      .join(' · '),
  };
}

/**
 * The strip across the top of a result: the charge the discussion is in, as one link to it, or a
 * plain "Not in a charge" for a document in none. It is inside the card, so it is plainly that
 * card's, and it names the charge, so it says where the link leads.
 */
function ChargeStrip({ charge }: { charge: ChargeOfResult | null }): ReactElement {
  const stripClass = '-mx-3 -mt-3 flex items-center gap-2 border-b px-3 py-1.5 text-sm';
  if (!charge) {
    return (
      <div
        className={`${stripClass} border-dashed text-muted-foreground`}
        data-discussion-charge-link
      >
        <Unlink className="size-4 shrink-0" aria-hidden />
        {t('Not in a charge')}
      </div>
    );
  }
  const { name, details } = chargeStripParts(charge);
  return (
    <Link
      to={ROUTES.CHARGES.DETAIL(charge.id)}
      aria-label={t('Open charge: {label}', { label: [name, details].filter(Boolean).join(' · ') })}
      className={`${stripClass} group bg-muted/40 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
      data-discussion-charge-link
    >
      <Receipt className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 truncate">
        <span className="font-medium">{name}</span>
        {details && <span className="text-muted-foreground"> · {details}</span>}
      </span>
      <span className="ms-auto flex shrink-0 items-center gap-1 text-hc-accent-fg">
        <span className="hidden sm:inline">{t('Open charge')}</span>
        <ArrowRight
          className="size-4 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
          aria-hidden
        />
      </span>
    </Link>
  );
}

type ResultProps = {
  node: Node;
  actions: DiscussionActions;
  onReply: (input: ReplyToDiscussionInput) => Promise<boolean>;
};

/**
 * One result: the discussion, as the charge's section shows it and with the same actions, under a
 * strip that names its charge and links to it. A discussion on a document that is in no charge has
 * no charge to link to; the strip says so, and everything can still be done to it here.
 */
function DiscussionResult({ node, actions, onReply }: ResultProps): ReactElement {
  const businessId = discussionBusinessId(node);
  // The actions are made once for the page; the business to mention people of is each result's own.
  const resultActions = useMemo<DiscussionActions | undefined>(
    () => (businessId ? { ...actions, businessId } : undefined),
    [actions, businessId],
  );
  return (
    <div data-discussion-result>
      <DiscussionView
        data={node}
        actions={resultActions}
        context={<ChargeStrip charge={node.charge ?? null} />}
      >
        {businessId && (
          <DiscussionReplyBox businessId={businessId} discussionId={node.id} onReply={onReply} />
        )}
      </DiscussionView>
    </div>
  );
}

type PageProps = {
  filter: DiscussionFilter;
  /** The cursor this window starts after; null for the first. */
  after: string | null;
  /** Changes whenever a discussion did: the window is read again. */
  version: number;
  /** Whether it is the last window loaded: only that one offers "Load more". */
  isLast: boolean;
  onLoadMore: (endCursor: string) => void;
  actions: DiscussionActions;
  onReply: (input: ReplyToDiscussionInput) => Promise<boolean>;
  /** What to say when the first window is empty. */
  empty: string;
};

/** One window of the results, read by its own query: a page after another, as the list is paged. */
function DiscussionsResultsPage({
  filter,
  after,
  version,
  isLast,
  onLoadMore,
  actions,
  onReply,
  empty,
}: PageProps): ReactElement {
  const [{ data, fetching, error }, refetch] = useQuery({
    query: DiscussionsPageDocument,
    variables: { filter, first: DISCUSSIONS_PAGE_SIZE, after },
  });

  // A change made here (or anywhere) may move, drop or add a result: read the window again. The
  // old one stays on screen meanwhile.
  const lastVersion = useRef(version);
  useEffect(() => {
    if (lastVersion.current !== version) {
      lastVersion.current = version;
      refetch({ requestPolicy: 'network-only' });
    }
  }, [version, refetch]);

  const connection = data?.discussions;
  if (!connection) {
    return fetching || !error ? (
      <AccounterBarSpinner className="my-3 self-center text-gray-900" />
    ) : (
      <p className="py-2 text-sm text-destructive" role="alert">
        {t('Could not load the discussions.')}
      </p>
    );
  }
  if (after === null && connection.edges.length === 0) {
    return <p className="py-2 text-sm text-muted-foreground">{empty}</p>;
  }
  const { endCursor } = connection.pageInfo;
  return (
    <>
      {after === null && (
        <p className="text-sm text-muted-foreground" data-discussions-total>
          {connection.totalCount} {connection.totalCount === 1 ? t('discussion') : t('discussions')}
        </p>
      )}
      {connection.edges.map(edge => (
        <DiscussionResult key={edge.node.id} node={edge.node} actions={actions} onReply={onReply} />
      ))}
      {isLast && connection.pageInfo.hasNextPage && endCursor && (
        <Button
          type="button"
          variant="outline"
          className="self-center"
          disabled={fetching}
          onClick={() => onLoadMore(endCursor)}
          data-load-more
        >
          {t('Load more')}
        </Button>
      )}
    </>
  );
}

type Props = Pick<PageProps, 'filter' | 'version' | 'actions' | 'onReply' | 'empty'>;

/**
 * The discussions that match a filter, a window of them at a time: "Load more" reads the next one
 * with the cursor the last one ended at. Give it a `key` that changes with the filter, so a new
 * filter starts again from the first window.
 */
export function DiscussionsResults(props: Props): ReactElement {
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const loadMore = useCallback(
    (endCursor: string) => setCursors(current => [...current, endCursor]),
    [],
  );
  return (
    <div className="flex flex-col gap-4" data-discussions-results>
      {cursors.map((after, index) => (
        <DiscussionsResultsPage
          key={after ?? 'first'}
          {...props}
          after={after}
          isLast={index === cursors.length - 1}
          onLoadMore={loadMore}
        />
      ))}
    </div>
  );
}
