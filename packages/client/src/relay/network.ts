import { meros } from 'meros/browser';
import {
  createOperationDescriptor,
  getRequest,
  Observable,
  stableCopy,
  type FetchFunction,
  type GraphQLResponse,
  type GraphQLTaggedNode,
  type RequestParameters,
  type UploadableMap,
  type Variables,
} from 'relay-runtime';
import { toast } from 'sonner';
import { trackGraphqlRequest } from '../helpers/graphql-activity.js';
import { mutationGeneration, noteMutationAnswered } from '../helpers/mutation-generation.js';
import { t } from '../i18n/index.js';
import { translateErrors, withServerText } from '../i18n/server-text.js';
import { API_FETCH_OPTIONS } from '../lib/auth-mode.js';
import {
  getAuthHeaders,
  hasUnauthenticatedError,
  refreshAuth,
  resolveGraphQLUrl,
} from '../providers/urql.js';
import {
  createIncrementalReader,
  errorsOf,
  INCREMENTAL_ACCEPT,
  mapErrors,
  type GraphQLError,
  type ResponsePart,
} from './incremental-delivery.js';

/**
 * Relay's network layer: one POST per operation to the same endpoint, with the same credentials
 * and business scope, as urql's (`providers/urql.tsx`).
 *
 * It differs from urql's fetch in one way that matters. Relay needs each `@defer`red fragment as
 * a response of its own, with its `path` and `label`, where urql merges the parts into one growing
 * result. So the multipart response is read here and handed over fragment by fragment
 * (`incremental-delivery.ts` says how).
 */

/** How often a query is sent again after the connection failed before anything arrived. */
const NETWORK_RETRIES = 2;
const RETRY_DELAY_MS = 1000;

/** The same toast urql's error handler raises for a failed query (`providers/urql-error-handler.ts`). */
function reportGraphQLErrors(errors: GraphQLError[], isMutation: boolean): void {
  const [first] = errors;
  // Mutations report their own failures, and an account that is not set up yet fails every
  // operation at once, which the welcome screen explains.
  if (!first || isMutation || first.extensions?.code === 'ONBOARDING_REQUIRED') {
    return;
  }
  console.error('GraphQL Error:', first);
  toast.error(t('Operation Error'), {
    description: first.message || t('An error occurred while processing your request.'),
    duration: 5000,
  });
}

function reportNetworkError(error: unknown): void {
  console.error('Network Error:', error);
  toast.error(t('Network Error'), {
    description: t('Failed to connect to the server. Please check your connection.'),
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

/**
 * When each query was last sent, how many mutations had been answered by then, the GraphQL errors
 * its answer brought, so far, and whether a reader waits for it who leaves its failure to a toast.
 */
type Sent = { at: number; generation: number; errors: GraphQLError[]; needsToast: boolean };
const sentTimes = new Map<string, Sent>();

const noteSent = (key: string): Sent => {
  const sent: Sent = {
    at: Date.now(),
    generation: mutationGeneration(),
    errors: [],
    needsToast: false,
  };
  sentTimes.set(key, sent);
  return sent;
};

/**
 * The key a send is noted under: the operation's name and the variables in the form Relay sends
 * them, in which a variable left out or `undefined` is `null` and a default is filled in.
 */
const keyOf = (name: string, relayVariables: Variables): string =>
  `${name}:${JSON.stringify(stableCopy(relayVariables))}`;

/**
 * The key for a query and the variables a caller has, put in Relay's form first. Every reader and
 * writer of `sentTimes` outside the network layer goes through this, so a prefetch, a route loader
 * and the section that reads their data always agree on what was sent.
 */
function sentKey(query: GraphQLTaggedNode, variables: Variables): string {
  const { request } = createOperationDescriptor(getRequest(query), variables);
  return keyOf(request.node.params.name, request.variables);
}

/** Data fetched less than this long ago is shown as it is, without asking the server again. */
export const FRESH_MS = 30_000;

/**
 * Whether the query was sent with these variables less than `FRESH_MS` ago, whoever sent it (a
 * route loader, a prefetch, a screen's own read), and nothing was saved since. A screen that finds
 * its data in the store uses this to decide whether to show it without asking again: a save through
 * either client may have changed it.
 */
export function wasSentRecently(query: GraphQLTaggedNode, variables: Variables): boolean {
  const sent = sentTimes.get(sentKey(query, variables));
  return !!sent && sent.generation === mutationGeneration() && Date.now() - sent.at <= FRESH_MS;
}

/**
 * Whether something was saved since the query was last sent with these variables, so its answer may
 * be from before the save. False when it was never sent.
 */
export function wasSentBeforeSave(query: GraphQLTaggedNode, variables: Variables): boolean {
  const sent = sentTimes.get(sentKey(query, variables));
  return !!sent && sent.generation !== mutationGeneration();
}

/**
 * The GraphQL errors in the answer to the last send of the query with these variables. Relay keeps
 * them from whoever reads the data beside them, and so from a reader that joined a request someone
 * else sent (a route loader).
 */
export function errorsInAnswer(
  query: GraphQLTaggedNode,
  variables: Variables,
): readonly GraphQLError[] {
  return sentTimes.get(sentKey(query, variables))?.errors ?? [];
}

/**
 * Has a failure of the request on its way for the query raise a toast, whoever sent it. A reader
 * that joins a prefetch would otherwise wait for data that never comes, and not be told.
 */
export function reportFailureOf(query: GraphQLTaggedNode, variables: Variables): void {
  const sent = sentTimes.get(sentKey(query, variables));
  if (sent) {
    sent.needsToast = true;
  }
}

/**
 * Forgets when the query was last sent with these variables, so that what the store has of it no
 * longer counts as recent: its next reader shows it and asks the server again.
 */
export function forgetSent(query: GraphQLTaggedNode, variables: Variables): void {
  sentTimes.delete(sentKey(query, variables));
}

/** Records that what the query returns for these variables has just been fetched another way. */
export function noteFetched(query: GraphQLTaggedNode, variables: Variables): void {
  noteSent(sentKey(query, variables));
}

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

/**
 * `networkCacheConfig` for a request nobody is waiting for (a prefetch): its failure raises no
 * toast. Whoever reads the data later asks again, and that request reports; a reader that joins it
 * on its way asks for the toast (`reportFailureOf`).
 */
export const QUIET_REQUEST = { metadata: { quiet: true } } as const;

/**
 * `networkCacheConfig` for a request whose caller reports a failure that leaves no data itself (a
 * route loader, whose error page or 404 says it): only errors beside data raise a toast.
 */
export const FAILURE_REPORTED_BY_CALLER = { metadata: { quietWithoutData: true } } as const;

/**
 * A request's `metadata.onErrors`: told of the GraphQL errors in its answer, which Relay itself
 * keeps from the caller when there is data beside them.
 */
export type OnErrors = (errors: GraphQLError[]) => void;

/**
 * The variables that leave the browser. Relay fills in `null` for every variable a caller left out,
 * and the server tells the two apart: `null` clears a field that a missing variable leaves as it
 * is. So a mutation names the variables its caller gave (`metadata.given`), and only those are sent.
 */
function sentVariables(variables: Variables, given: readonly string[] | undefined): Variables {
  return given
    ? Object.fromEntries(Object.entries(variables).filter(([name]) => given.includes(name)))
    : variables;
}

/**
 * The body of a request, and its type. With files it is a form (the GraphQL multipart request
 * specification): the operation, a map from each part to the variable it fills, and the files.
 * The browser sets a form's own type, with its boundary.
 */
function requestBody(
  request: RequestParameters,
  variables: Variables,
  uploadables: UploadableMap | null | undefined,
): { body: BodyInit; headers: Record<string, string> } {
  const operation = JSON.stringify({ operationName: request.name, query: request.text, variables });
  if (!uploadables) {
    return { body: operation, headers: { 'content-type': 'application/json' } };
  }
  const files = Object.entries(uploadables);
  const form = new FormData();
  form.append('operations', operation);
  form.append('map', JSON.stringify(Object.fromEntries(files.map(([path], i) => [i, [path]]))));
  for (const [i, [, file]] of files.entries()) {
    form.append(String(i), file);
  }
  return { body: form, headers: {} };
}

export const fetchGraphQL: FetchFunction = (request, variables, cacheConfig, uploadables) =>
  Observable.create<GraphQLResponse>(sink => {
    const quiet = cacheConfig?.metadata?.quiet === true;
    const quietWithoutData = quiet || cacheConfig?.metadata?.quietWithoutData === true;
    const unscoped = cacheConfig?.metadata?.unscoped === true;
    const businessId = cacheConfig?.metadata?.businessId as string | undefined;
    const onErrors = cacheConfig?.metadata?.onErrors as OnErrors | undefined;
    const given = cacheConfig?.metadata?.given as readonly string[] | undefined;
    const abort = new AbortController();
    // Set once the whole response was handed over. Relay then ends its subscription, which must
    // not abort the request: the browser may still be reading the response's closing bytes, and
    // would report a request that succeeded as failed.
    let finished = false;
    const isQuery = request.operationKind === 'query';

    const send = async (): Promise<Response> => {
      const { body, headers } = requestBody(request, sentVariables(variables, given), uploadables);
      return trackGraphqlRequest(
        fetch(resolveGraphQLUrl(), {
          ...API_FETCH_OPTIONS,
          method: 'POST',
          headers: {
            ...getAuthHeaders({ unscoped, businessId }),
            ...headers,
            accept: INCREMENTAL_ACCEPT,
          },
          body,
          signal: abort.signal,
        }),
      );
    };

    const run = async (): Promise<void> => {
      // Relay hands the network its own form of the variables, the form `sentKey` puts others in.
      const sent = noteSent(keyOf(request.name, variables));
      let reauthenticated = false;
      let networkFailures = 0;
      for (;;) {
        let emitted = false;
        try {
          const response = await withServerText(send());
          const toRelayResponses = createIncrementalReader();
          let retry = false;
          for await (const received of readParts(response)) {
            const part = mapErrors(received, translateErrors);
            const errors = errorsOf(part);
            // The session ended: have them sign in and send the operation again, once. Nothing
            // has been handed to Relay yet, since the server refuses before it executes anything.
            if (!emitted && !reauthenticated && hasUnauthenticatedError(errors)) {
              reauthenticated = true;
              await refreshAuth();
              retry = true;
              break;
            }
            const withoutData = !emitted && part.data == null;
            if (sent.needsToast || (!quiet && !(quietWithoutData && withoutData))) {
              reportGraphQLErrors(errors, request.operationKind === 'mutation');
            }
            if (errors.length > 0) {
              sent.errors.push(...errors);
              onErrors?.(errors);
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
          if (request.operationKind === 'mutation') {
            noteMutationAnswered();
          }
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
          if (request.operationKind === 'mutation') {
            // It may have run before the connection failed.
            noteMutationAnswered();
          }
          if (sent.needsToast || !quietWithoutData) {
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
