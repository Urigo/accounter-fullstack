import { useEffect, useState, type ReactNode } from 'react';
import {
  CombinedError,
  createClient,
  fetchExchange,
  mapExchange,
  Provider,
  type AnyVariables,
  type Client,
  type Operation,
  type OperationContext,
  type OperationResult,
} from 'urql';
import { devtoolsExchange } from '@urql/devtools';
import { authExchange } from '@urql/exchange-auth';
import { retryExchange } from '@urql/exchange-retry';
import { graphqlUrlFor } from '../helpers/graphql-url.js';
import { resetMutationDedupe } from '../helpers/mutation-dedupe.js';
import { noteMutationAnswered } from '../helpers/mutation-generation.js';
import { translateErrors, withServerText } from '../i18n/server-text.js';
import { API_FETCH_OPTIONS, authMode } from '../lib/auth-mode.js';
import { noteSessionEnded, opensSignedIn, personOfThisPage } from '../lib/cookie-session.js';
import { requestInteractiveReauth } from '../lib/reauth-coordinator.js';
import { ROUTES } from '../router/routes.js';
import { handleUrqlError } from './urql-error-handler.js';
import { deferAbortFetch } from './urql-fetch.js';

const BUSINESS_SCOPE_LS_KEY = 'urql:businessScope';

/** Operation-context key marking a request as exempt from `x-business-scope`. */
export const SKIP_BUSINESS_SCOPE = 'skipBusinessScope';

/**
 * Sends one operation without the `x-business-scope` header. Pass as
 * `useQuery({ context: UNSCOPED_OPERATION_CONTEXT })`.
 *
 * Reserved for the query that *discovers* the scope: narrowing that one by the
 * scope is circular, since its result is the list a user needs in order to
 * leave a narrow scope. The MCP connector documents the same rule for its
 * membership bootstrap — see packages/mcp-server/src/upstream/memberships.ts.
 *
 * A frozen module constant, not an inline object: urql re-executes an operation
 * whenever its context identity changes, so a per-render literal would loop.
 */
export const UNSCOPED_OPERATION_CONTEXT: Partial<OperationContext> = Object.freeze({
  [SKIP_BUSINESS_SCOPE]: true,
});

/**
 * The `accept` header of every urql request. urql's own asks for `application/graphql-response+json`
 * first and the server answers with the first type it is asked for, but the proxy in front of the
 * deployed API compresses `application/json` and `multipart/mixed`, not that one: large lists
 * reached the browser uncompressed, several times their compressed size. `multipart/mixed` is for
 * `@defer`.
 *
 * With `application/json` the server answers 200 when an operation fails with GraphQL errors, where
 * the other type may give a 4xx or 5xx. Read a failure from the result's `error`, which is the same
 * for both, not from the response status.
 */
const GRAPHQL_ACCEPT = 'application/json, text/event-stream, multipart/mixed';

/**
 * Operation context that sends one operation to a single business, whatever the app-wide scope:
 * `x-business-scope` names that business alone. For a write that must land in the business a
 * record belongs to, when the screen lists records of several. Pass it per call (a mutation's
 * `execute(variables, context)`), not to `useQuery`: it is a new object each time.
 */
export function operationContextForBusiness(businessId: string): Partial<OperationContext> {
  return {
    [SKIP_BUSINESS_SCOPE]: true,
    // An operation's `fetchOptions` replace the client's, so those are repeated here.
    fetchOptions: {
      ...API_FETCH_OPTIONS,
      headers: { accept: GRAPHQL_ACCEPT, 'x-business-scope': businessId },
    },
  };
}

const devAuthUserId = import.meta.env.VITE_DEV_AUTH_USER_ID?.trim() ?? '';

/** Who a request is from under dev auth. In every other build the session cookie says it. */
function devAuthHeader(): Record<string, string> {
  if (authMode !== 'dev') {
    return {};
  }
  if (!devAuthUserId) {
    console.warn(
      'VITE_DEV_AUTH is enabled but VITE_DEV_AUTH_USER_ID is not set. Dev auth header will be omitted.',
    );
    return {};
  }
  return { 'X-Dev-Auth': devAuthUserId };
}

let loginRedirectInProgress = false;
let businessScope: string | null = (() => {
  try {
    return localStorage.getItem(BUSINESS_SCOPE_LS_KEY);
  } catch {
    return null;
  }
})();
let onClientReset: ((client: Client) => void) | null = null;

const clientResetListeners = new Set<() => void>();

/**
 * Calls `listener` whenever the GraphQL client is discarded: the business scope changed, so nothing
 * fetched before is valid any more. For a second client that must follow the same rule (the Relay
 * environment of the screens that use Relay). Returns the unsubscribe.
 */
export function onGraphqlClientReset(listener: () => void): () => void {
  clientResetListeners.add(listener);
  return () => {
    clientResetListeners.delete(listener);
  };
}

/**
 * Whether a request sent now would carry credentials, for route loaders that start a query before
 * the app has rendered.
 *
 * A loader must not send a query without them: the server would answer UNAUTHENTICATED, and the auth
 * exchange would respond to that with the interactive re-login flow, for a request no screen asked
 * for yet.
 */
export const canSendAuthenticatedRequests = (): boolean =>
  authMode === 'dev' ? !!devAuthUserId : opensSignedIn;

export function getBusinessScopeIds(): string[] {
  if (!businessScope) return [];
  return businessScope.split(',');
}

export function setBusinessScope(ids: string[]): void {
  businessScope = ids.length > 0 ? ids.join(',') : null;
  try {
    if (businessScope) {
      localStorage.setItem(BUSINESS_SCOPE_LS_KEY, businessScope);
    } else {
      localStorage.removeItem(BUSINESS_SCOPE_LS_KEY);
    }
  } catch {
    // ignore
  }
  resetUrqlClientAndNotify();
}

/**
 * The `x-business-scope` header for an operation, or nothing when no scope is
 * set or the operation opted out.
 */
function businessScopeHeader(operation: Operation<unknown, AnyVariables>): Record<string, string> {
  if (!businessScope) {
    return {};
  }
  if ((operation.context as Record<string, unknown> | undefined)?.[SKIP_BUSINESS_SCOPE] === true) {
    return {};
  }
  return { 'x-business-scope': businessScope };
}

/** Pages somebody signs in on. A refused request must not take them away from one. */
const isSignInPage = (pathname: string): boolean =>
  pathname === ROUTES.LOGIN || pathname === ROUTES.SIGN_IN_EMAIL;

/** Whether a response is the server saying the credentials it was sent are not valid (any more). */
export function hasUnauthenticatedError(
  errors: readonly { extensions?: Record<string, unknown> | null }[] | null | undefined,
): boolean {
  return errors?.some(error => error.extensions?.code === 'UNAUTHENTICATED') ?? false;
}

let authRefresh: Promise<void> | null = null;

/**
 * Has the person sign in again after the server answered UNAUTHENTICATED: in place where that can be
 * done, otherwise on the sign-in screen. Callers that ask while this is under way share it, so two
 * clients never open two prompts.
 */
export async function refreshAuth(): Promise<void> {
  if (authMode === 'dev') {
    // Nobody signs in: the request named no user, or one the server does not know.
    return;
  }
  authRefresh ??= signInOverEndedSession().finally(() => {
    authRefresh = null;
  });
  await authRefresh;
}

/**
 * The session was refused: it ended, and nothing renews it but signing in. A page that shows
 * somebody's data waits for them behind a dialog and keeps what they typed. One that showed nothing
 * yet goes to the sign-in screen, which leads back to it.
 */
async function signInOverEndedSession(): Promise<void> {
  const { pathname, search, hash } = window.location;
  const reason = noteSessionEnded();
  if (isSignInPage(pathname) || loginRedirectInProgress) {
    return;
  }
  if (personOfThisPage() && (await requestInteractiveReauth()) === 'authenticated') {
    return;
  }
  loginRedirectInProgress = true;
  const query = new URLSearchParams({ returnTo: pathname + search + hash });
  if (reason === 'never-kept') {
    query.set('error', 'SESSION_NOT_KEPT');
  } else {
    query.set('reauth', '1');
  }
  window.location.assign(`${ROUTES.LOGIN}?${query}`);
}

/**
 * The credentials and business scope of a request, as urql's auth exchange adds them to its own
 * operations. For a client that does its own fetching (the Relay network layer), so both send the
 * same. The session itself is a cookie, which {@link API_FETCH_OPTIONS} has the browser send.
 * `unscoped` leaves the business scope out, as `UNSCOPED_OPERATION_CONTEXT` does for a urql
 * operation; `businessId` names another business in its place, as `operationContextForBusiness`
 * does.
 */
export function getAuthHeaders({
  unscoped = false,
  businessId,
}: { unscoped?: boolean; businessId?: string } = {}): Record<string, string> {
  const scopeId = businessId ?? (unscoped ? null : businessScope);
  return { ...devAuthHeader(), ...(scopeId ? { 'x-business-scope': scopeId } : {}) };
}

/**
 * The GraphQL endpoint for this build.
 *
 * `VITE_GRAPHQL_URL` wins when set, which is what makes preview deploys, branch
 * environments and a per-developer backend possible. It is checked for a
 * non-empty value rather than merely being defined: `vite.config.ts` supplies it
 * through `define`, which substitutes an empty string when the underlying
 * `GRAPHQL_URL` is unset rather than leaving the key absent.
 *
 * Without it, the per-`MODE` defaults of `graphqlUrlFor` apply.
 */
export function resolveGraphQLUrl(): string {
  return graphqlUrlFor(import.meta.env.VITE_GRAPHQL_URL, import.meta.env.MODE);
}

const fetchFromServer = deferAbortFetch();
const withServerTextFetch: typeof fetch = (input, init) =>
  withServerText(fetchFromServer(input, init));

/** The result with its GraphQL errors in the interface language. */
function inInterfaceLanguage(result: OperationResult): OperationResult {
  const { error } = result;
  if (!error || error.graphQLErrors.length === 0) {
    return result;
  }
  const graphQLErrors = translateErrors(error.graphQLErrors);
  return graphQLErrors === error.graphQLErrors
    ? result
    : { ...result, error: new CombinedError({ ...error, graphQLErrors }) };
}

/**
 * Singleton URQL client for use in loaders and server-side operations
 * This is separate from the Provider client to avoid React context dependencies
 */
let globalClient: Client | null = null;

export function getUrqlClient(): Client {
  if (globalClient) {
    return globalClient;
  }

  const url = resolveGraphQLUrl();

  globalClient = createClient({
    url,
    // Every operation goes to one URL, as a POST. The API is on another origin, so each request
    // needs a CORS preflight, and browsers cache a preflight per URL (the server allows two hours).
    // urql's default sends queries as GET with the query and variables in the URL, so every new
    // page or filter was a new URL and paid a preflight round trip of its own.
    preferGetMethod: false,
    fetchOptions: { ...API_FETCH_OPTIONS, headers: { accept: GRAPHQL_ACCEPT } },
    // Aborts a request a task after urql does, so ending a deferred query mid-stream logs no
    // uncaught AbortError. See `urql-fetch.ts`.
    // Its answer waits for the Hebrew of server messages, when that is the language.
    fetch: withServerTextFetch,
    exchanges: [
      // Dev only, and first so it observes every operation and result. Tree-shaken
      // from production builds by the constant condition.
      ...(import.meta.env.DEV ? [devtoolsExchange] : []),
      mapExchange({
        onResult(received) {
          if (received.operation.kind === 'mutation') {
            // What Relay has of the pickers' lists and the user context may be out of date.
            noteMutationAnswered();
          }
          const result = inInterfaceLanguage(received);
          handleUrqlError(result);
          return result;
        },
      }),
      // No document cache: an explicit `exchanges` array means urql installs none of its own, so
      // a query goes to the network and a screen refetches after its own mutations. The user
      // context and the pickers' lists are read through Relay (`relay/lookup-query.ts`).
      authExchange(async utils => ({
        willAuthError(): boolean {
          // Avoid eager refresh loops; refresh only after explicit UNAUTHENTICATED responses.
          return false;
        },
        addAuthToOperation(operation): Operation<void, AnyVariables> {
          return utils.appendHeaders(operation, {
            ...devAuthHeader(),
            ...businessScopeHeader(operation),
          });
        },
        didAuthError(error): boolean {
          return hasUnauthenticatedError(error.graphQLErrors);
        },
        refreshAuth,
      })),
      // After `authExchange`, deliberately: auth then sees a single settled result
      // rather than every retry attempt, so a retry can never drive
      // `didAuthError`/`refreshAuth`.
      //
      // The mutation guard is not belt-and-braces. `@urql/exchange-retry` does
      // not exclude mutations on its own — `retryIf`'s return value is the whole
      // decision — so without it a write that failed mid-flight would be
      // resubmitted, and none of ours are idempotent. Queries and subscriptions
      // retry on network errors only; a GraphQL error is an answer, not a
      // failure, and will not change on a second attempt.
      retryExchange({
        retryIf: (error, operation) => operation.kind !== 'mutation' && !!error.networkError,
      }),
      fetchExchange,
    ],
  });

  return globalClient;
}

/**
 * Reset the global client (useful for tests)
 */
export function resetUrqlClient(): void {
  globalClient = null;
  loginRedirectInProgress = false;
}

/**
 * Discards the client and hands the Provider a fresh one.
 *
 * `resetUrqlClient` alone only clears the singleton, so anything already
 * holding the old `Client` — every mounted `useQuery`, via the Provider — keeps
 * using it, along with any cache an exchange is holding.
 */
function resetUrqlClientAndNotify(): void {
  resetUrqlClient();
  // In a new scope an identical mutation is no longer a duplicate of the last one.
  resetMutationDedupe();
  onClientReset?.(getUrqlClient());
  for (const listener of clientResetListeners) {
    listener();
  }
}

export function UrqlProvider({ children }: { children?: ReactNode }): ReactNode {
  const [client, setClient] = useState(getUrqlClient);

  useEffect(() => {
    onClientReset = setClient;
    return () => {
      if (onClientReset === setClient) onClientReset = null;
    };
  }, []);

  return <Provider value={client}>{children}</Provider>;
}
