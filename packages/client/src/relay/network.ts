import { meros } from 'meros/browser';
import {
  Observable,
  stableCopy,
  type FetchFunction,
  type GraphQLResponse,
  type GraphQLSingularResponse,
  type Variables,
} from 'relay-runtime';
import { toast } from 'sonner';
import {
  getAuthHeaders,
  hasUnauthenticatedError,
  refreshAuth,
  resolveGraphQLUrl,
} from '../providers/urql.js';

/**
 * Relay's network layer: one POST per operation to the same endpoint, with the same credentials
 * and business scope, as urql's (`providers/urql.tsx`).
 *
 * It differs from urql's fetch in one way that matters. Relay needs each `@defer`red part as the
 * server sent it, with its `path` and `label`, where urql merges the parts into one growing
 * result. So the multipart response is read here and handed over part by part.
 */

type GraphQLError = {
  message: string;
  path?: readonly (string | number)[];
  extensions?: Record<string, unknown> | null;
};

/** One part of a response, in the shape of the GraphQL incremental delivery proposal. */
export type ResponsePart = {
  data?: Record<string, unknown> | null;
  errors?: GraphQLError[];
  extensions?: Record<string, unknown>;
  hasNext?: boolean;
  incremental?: {
    data?: Record<string, unknown> | null;
    path: (string | number)[];
    label?: string;
    errors?: GraphQLError[];
  }[];
};

/** How often a query is sent again after the connection failed before anything arrived. */
const NETWORK_RETRIES = 2;
const RETRY_DELAY_MS = 1000;

/**
 * Turns one part of the server's response into what Relay's executor takes: the first part as it
 * is, each deferred fragment as a response of its own with its `path` and `label`. The last one is
 * marked final, which is how Relay learns that nothing more is coming for the operation.
 */
export function toRelayResponses(part: ResponsePart): GraphQLSingularResponse[] {
  const responses: GraphQLSingularResponse[] = [];
  if (part.data !== undefined || part.errors?.length) {
    responses.push({
      data: part.data ?? undefined,
      errors: part.errors,
      extensions: part.extensions,
    } as GraphQLSingularResponse);
  }
  for (const patch of part.incremental ?? []) {
    // A patch without data is a deferred fragment that failed; its errors are reported with the
    // part, and Relay has nothing to write for it.
    if (patch.data == null) {
      continue;
    }
    responses.push({
      data: patch.data,
      path: patch.path,
      label: patch.label,
      errors: patch.errors,
    } as GraphQLSingularResponse);
  }
  // `hasNext` is only present on a response that arrives in parts.
  const last = responses.at(-1);
  if (last && part.hasNext === false) {
    (last as { extensions?: Record<string, unknown> }).extensions = {
      ...last.extensions,
      is_final: true,
    };
  }
  return responses;
}

function errorsOf(part: ResponsePart): GraphQLError[] {
  return [...(part.errors ?? []), ...(part.incremental ?? []).flatMap(patch => patch.errors ?? [])];
}

/** The same toast urql's error handler raises for a failed query (`providers/urql-error-handler.ts`). */
function reportGraphQLErrors(errors: GraphQLError[], isMutation: boolean): void {
  const [first] = errors;
  // Mutations report their own failures, and an account that is not set up yet fails every
  // operation at once, which the welcome screen explains.
  if (!first || isMutation || first.extensions?.code === 'ONBOARDING_REQUIRED') {
    return;
  }
  console.error('GraphQL Error:', first);
  toast.error('Operation Error', {
    description: first.message || 'An error occurred while processing your request.',
    duration: 5000,
  });
}

function reportNetworkError(error: unknown): void {
  console.error('Network Error:', error);
  toast.error('Network Error', {
    description: 'Failed to connect to the server. Please check your connection.',
    duration: 5000,
  });
}

async function* readParts(response: Response): AsyncGenerator<ResponsePart> {
  const parts = await meros<ResponsePart>(response);
  if (parts instanceof Response) {
    // Not multipart: an operation with nothing deferred, or an error before execution.
    yield (await parts.json()) as ResponsePart;
    return;
  }
  for await (const part of parts) {
    if (part.json) {
      yield part.body;
    }
  }
}

const sentTimes = new Map<string, number>();

const sentKey = (name: string, variables: Variables): string =>
  `${name}:${JSON.stringify(stableCopy(variables))}`;

/**
 * When the operation was last sent with these variables, whoever sent it (a route loader, a
 * screen's own read). A screen that finds its data in the store uses this to decide whether the
 * data is recent enough to show without asking again.
 */
export function lastSentAt(name: string, variables: Variables): number | undefined {
  return sentTimes.get(sentKey(name, variables));
}

/** Data fetched less than this long ago is shown as it is, without asking the server again. */
export const FRESH_MS = 30_000;

/** Whether the operation was sent with these variables less than `FRESH_MS` ago. */
export function wasSentRecently(name: string, variables: Variables): boolean {
  return Date.now() - (lastSentAt(name, variables) ?? 0) <= FRESH_MS;
}

/**
 * Forgets when the operation was last sent with these variables, so that what the store has of it no
 * longer counts as recent: its next reader shows it and asks the server again.
 */
export function forgetSent(name: string, variables: Variables): void {
  sentTimes.delete(sentKey(name, variables));
}

/** Records that what the operation returns for these variables has just been fetched another way. */
export function noteFetched(name: string, variables: Variables): void {
  sentTimes.set(sentKey(name, variables), Date.now());
}

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

/**
 * `networkCacheConfig` for a request nobody is waiting for (a prefetch): its failure raises no
 * toast. Whoever reads the data later asks again, and that request reports.
 */
export const QUIET_REQUEST = { metadata: { quiet: true } } as const;

export const fetchGraphQL: FetchFunction = (request, variables, cacheConfig) =>
  Observable.create<GraphQLResponse>(sink => {
    const quiet = cacheConfig?.metadata?.quiet === true;
    const abort = new AbortController();
    // Set once the whole response was handed over. Relay then ends its subscription, which must
    // not abort the request: the browser may still be reading the response's closing bytes, and
    // would report a request that succeeded as failed.
    let finished = false;
    const isQuery = request.operationKind === 'query';

    const send = async (): Promise<Response> =>
      fetch(resolveGraphQLUrl(), {
        method: 'POST',
        headers: {
          ...(await getAuthHeaders()),
          'content-type': 'application/json',
          accept: 'multipart/mixed, application/json',
        },
        body: JSON.stringify({ operationName: request.name, query: request.text, variables }),
        signal: abort.signal,
      });

    const run = async (): Promise<void> => {
      noteFetched(request.name, variables);
      let reauthenticated = false;
      let networkFailures = 0;
      for (;;) {
        let emitted = false;
        try {
          const response = await send();
          let retry = false;
          for await (const part of readParts(response)) {
            const errors = errorsOf(part);
            // The token expired: get a new one and send the operation again, once. Nothing has
            // been handed to Relay yet, since the server refuses before it executes anything.
            if (!emitted && !reauthenticated && hasUnauthenticatedError(errors)) {
              reauthenticated = true;
              await refreshAuth();
              retry = true;
              break;
            }
            if (!quiet) {
              reportGraphQLErrors(errors, request.operationKind === 'mutation');
            }
            const responses = toRelayResponses(part);
            if (responses.length > 0) {
              emitted = true;
              sink.next(responses.length === 1 ? responses[0]! : responses);
            }
          }
          if (retry) {
            continue;
          }
          finished = true;
          sink.complete();
          return;
        } catch (error) {
          if (abort.signal.aborted) {
            return;
          }
          // A query that got no answer at all is safe to send again; a mutation may have run.
          if (isQuery && !emitted && networkFailures < NETWORK_RETRIES) {
            networkFailures++;
            await sleep(RETRY_DELAY_MS * networkFailures);
            continue;
          }
          if (!quiet) {
            reportNetworkError(error);
          }
          sink.error(error instanceof Error ? error : new Error(String(error)));
          return;
        }
      }
    };

    void run();
    return () => {
      if (!finished) {
        abort.abort();
      }
    };
  });
