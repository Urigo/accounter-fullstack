import { useCallback, useEffect } from 'react';
import { graphql } from 'react-relay';
import { useQuery, type CombinedError } from 'urql';
import {
  AgentFeedbackDocument,
  type AgentFeedbackQuery,
  type AgentFeedbackStatus,
} from '../gql/graphql.js';
import { UNSCOPED_OPERATION_CONTEXT } from '../providers/urql.js';
import type { UseAgentFeedbackCountQuery } from '../relay/__generated__/UseAgentFeedbackCountQuery.graphql.js';
import { useSectionQuery } from '../relay/section-query.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query AgentFeedback($status: AgentFeedbackStatus, $limit: Int) {
    agentFeedback(status: $status, limit: $limit) {
      id
      businessId
      kind
      summary
      details
      subject
      agentName
      status
      createdAt
    }
  }
`;

const countQuery = graphql`
  query UseAgentFeedbackCountQuery {
    agentFeedback(status: NEW, limit: 200) {
      id
    }
  }
`;

/** The most the server returns in one read. */
export const AGENT_FEEDBACK_LIMIT = 200;

export type AgentFeedbackItem = AgentFeedbackQuery['agentFeedback'][number];

type UseAgentFeedback = {
  fetching: boolean;
  error: CombinedError | undefined;
  feedback: AgentFeedbackItem[];
  /** Reads the list again from the server, e.g. after a status change. */
  refresh: () => void;
};

/**
 * Feedback agents sent through the API, newest first, for every business the caller belongs to.
 *
 * Sent without the app-wide business scope on purpose: feedback is about the API, not one
 * business's books, so the page lists it for all of them at once. The server still limits the read
 * to the caller's memberships, and refuses it to a request that declares an agent client.
 */
export const useAgentFeedback = (options: {
  status: AgentFeedbackStatus | null;
  pause?: boolean;
}): UseAgentFeedback => {
  const [{ data, fetching, error }, reexecute] = useQuery({
    query: AgentFeedbackDocument,
    variables: { status: options.status, limit: AGENT_FEEDBACK_LIMIT },
    context: UNSCOPED_OPERATION_CONTEXT,
    pause: options.pause ?? false,
  });

  const refresh = useCallback(() => reexecute({ requestPolicy: 'network-only' }), [reexecute]);

  return { fetching, error, feedback: data?.agentFeedback ?? [], refresh };
};

/** Re-reads of the new-feedback count, registered by every mounted {@link useNewAgentFeedbackCount}. */
const countListeners = new Set<() => void>();

/**
 * Tells the sidebar badges that feedback changed state: the count would otherwise stay as it was
 * until the page is reloaded.
 */
export function notifyAgentFeedbackChanged(): void {
  for (const listener of countListeners) {
    listener();
  }
}

/**
 * How many notes are still `NEW`, across the caller's businesses, for the sidebar badge. Capped at
 * the server's read limit; the badge shows `200+` past it.
 */
export const useNewAgentFeedbackCount = (options?: { pause?: boolean }): number | null => {
  const pause = options?.pause ?? false;
  const [{ data }, reexecute] = useSectionQuery<UseAgentFeedbackCountQuery>(
    countQuery,
    {},
    { pause, unscoped: true },
  );

  useEffect(() => {
    if (pause) {
      return;
    }
    const listener = (): void => void reexecute();
    countListeners.add(listener);
    return () => {
      countListeners.delete(listener);
    };
  }, [pause, reexecute]);

  return data ? data.agentFeedback.length : null;
};
