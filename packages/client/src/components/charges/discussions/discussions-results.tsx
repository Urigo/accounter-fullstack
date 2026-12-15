import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from 'urql';
import { AccounterBarSpinner } from '@/components/ui/accounter-spinner.js';
import { Button } from '@/components/ui/button.js';
import {
  DiscussionsPageDocument,
  type DiscussionFilter,
  type DiscussionsPageQuery,
  type ReplyToDiscussionInput,
} from '../../../gql/graphql.js';
import { ROUTES } from '../../../router/routes.js';
import type { DiscussionActions } from './discussion-actions.js';
import { DiscussionReplyBox } from './discussion-reply-box.js';
import { DiscussionView } from './discussion-view.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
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

type ResultProps = {
  node: Node;
  actions: DiscussionActions;
  onReply: (input: ReplyToDiscussionInput) => Promise<boolean>;
};

/**
 * One result: the discussion, as the charge's section shows it and with the same actions, and where
 * to find it. A discussion on a document that is in no charge has no charge to link to; it is
 * marked as such, and everything can still be done to it here.
 */
function DiscussionResult({ node, actions, onReply }: ResultProps): ReactElement {
  const businessId = discussionBusinessId(node);
  // The actions are made once for the page; the business to mention people of is each result's own.
  const resultActions = useMemo<DiscussionActions | undefined>(
    () => (businessId ? { ...actions, businessId } : undefined),
    [actions, businessId],
  );
  return (
    <div className="flex flex-col gap-1" data-discussion-result>
      <div className="flex justify-end text-xs" data-discussion-charge-link>
        {node.charge ? (
          <Link
            className="text-primary underline-offset-4 hover:underline"
            to={ROUTES.CHARGES.DETAIL(node.charge.id)}
          >
            Open the charge
          </Link>
        ) : (
          <span className="text-muted-foreground">Not in a charge</span>
        )}
      </div>
      <DiscussionView data={node} actions={resultActions}>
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
        Could not load the discussions.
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
          {connection.totalCount} {connection.totalCount === 1 ? 'discussion' : 'discussions'}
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
          Load more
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
    <div className="flex flex-col gap-3" data-discussions-results>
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
