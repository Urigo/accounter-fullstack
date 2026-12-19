import type { GraphQLTaggedNode, OperationType } from 'relay-runtime';
import { canSendAuthenticatedRequests } from '../../providers/urql.js';
import type { UserInfo } from '../../providers/user-provider.js';
import { readLoaderUserContext, rememberedUserContext } from './root-loader.js';

type GraphQLError = { path?: readonly (string | number)[]; extensions?: { code?: unknown } };

/** The server's answer for an id that matches no financial entity (and only that: not a nested miss) */
const isEntityNotFound = ({ extensions, path }: GraphQLError): boolean =>
  extensions?.code === 'NOT_FOUND' && path?.length === 1 && path[0] === 'financialEntity';

/** Relay fails a response without data with an error that carries the response's errors. */
const responseErrorsOf = (error: unknown): GraphQLError[] =>
  (error as { source?: { errors?: GraphQLError[] | null } } | null)?.source?.errors ?? [];

/**
 * Runs a detail screen's `financialEntity(id)` query through Relay for its route loader, and
 * returns the result once there is an entity in it. The screen then reads it from Relay's store.
 *
 * A miss is a 404 page and a failure with no entity reaches the error boundary, so neither raises
 * the error toast on top. A failure beside an entity is reported with a toast, by the network layer.
 *
 * Relay is imported here, not with the router: the router is in the first chunk of every screen.
 */
/**
 * Starts the prefetch of the tab a page opens on, beside the page query: once the screen's module
 * (which holds the tab prefetches) is in and a request can carry credentials, as for the page
 * query. Its owner and year variables come from the user context this browser read last
 * ({@link rememberedUserContext}), so the prefetch does not wait a round trip for a new one; on a
 * first visit it waits for the root loader's read. Nothing waits for it and every failure is
 * dropped: the tab reads its data again when it opens.
 */
export function prefetchLandingTab<TScreen>(
  screen: Promise<TScreen>,
  prefetch: (screen: TScreen, context: UserInfo['context']) => Promise<unknown> | null,
): void {
  const remembered = rememberedUserContext();
  void Promise.all([
    screen,
    remembered
      ? Promise.resolve(canSendAuthenticatedRequests()).then(canSend =>
          canSend ? remembered : null,
        )
      : readLoaderUserContext(),
  ])
    .then(([module, context]) => (context ? prefetch(module, context) : null))
    .catch(() => undefined);
}

export async function loadFinancialEntity<
  TQuery extends OperationType & { response: { financialEntity?: unknown } },
>(query: GraphQLTaggedNode, variables: TQuery['variables']): Promise<TQuery['response']> {
  const [{ fetchSectionQuery }, { FAILURE_REPORTED_BY_CALLER }] = await Promise.all([
    import('../../relay/section-query.js'),
    import('../../relay/network.js'),
    // On a cold load the loader runs before the Auth0 bridge has a token: a query sent then is
    // rejected and sent again. Without a session it goes anyway and starts the login as before.
    canSendAuthenticatedRequests(),
  ]);

  let data: TQuery['response'] | null | undefined;
  try {
    data = await fetchSectionQuery<TQuery>(query, variables, FAILURE_REPORTED_BY_CALLER);
  } catch (error) {
    // A failed request is not a missing entity: let the error boundary report it as an error.
    // The server reports an unknown id as NOT_FOUND, which is a 404 like any other miss.
    if (!responseErrorsOf(error).some(isEntityNotFound)) {
      throw error;
    }
  }
  if (!data?.financialEntity) {
    throw new Response('Financial entity not found', { status: 404 });
  }
  return data;
}
