import type { ShouldRevalidateFunction } from 'react-router-dom';
import { UserContextDocument } from '../../gql/graphql.js';
import { REMEMBERED_USER_CONTEXT_KEY } from '../../helpers/remembered-user-context.js';
import {
  canSendAuthenticatedRequests,
  getBusinessScopeIds,
  getUrqlClient,
} from '../../providers/urql.js';
import { toUserInfoContext, type UserInfo } from '../../providers/user-provider.js';

/** The last user context read in this browser, with the business scope it was read in. */
type RememberedUserContext = { scope: string; context: UserInfo['context'] };

function rememberUserContext(context: UserInfo['context']): void {
  try {
    const entry: RememberedUserContext = { scope: getBusinessScopeIds().join(','), context };
    localStorage.setItem(REMEMBERED_USER_CONTEXT_KEY, JSON.stringify(entry));
  } catch {
    // No storage: the next cold load waits for the user context instead.
  }
}

/**
 * The user context the last read in this browser returned, if it was read in the business scope
 * that is active now. For a route loader that would otherwise wait a round trip for the user
 * context only to build a prefetch's variables: a stale value costs a wasted prefetch, since the
 * tab reads again with the variables of the user context it is given, and the server decides what
 * any request may see. Null when there is none, or it belongs to another scope.
 */
export function rememberedUserContext(): UserInfo['context'] | null {
  try {
    const raw = localStorage.getItem(REMEMBERED_USER_CONTEXT_KEY);
    if (!raw) {
      return null;
    }
    const entry = JSON.parse(raw) as Partial<RememberedUserContext> | null;
    if (!entry?.context || entry.scope !== getBusinessScopeIds().join(',')) {
      return null;
    }
    return entry.context;
  } catch {
    return null;
  }
}

/**
 * The user context, read the way the user provider reads it: the same query with the same (empty)
 * variables, so a read already answered or in flight is shared (`lookupCacheExchange`, urql's own
 * sharing of an active query) instead of sent again. Null without a session or on a failure: the
 * provider reads it too, and reports a failure itself.
 */
export function readLoaderUserContext(): Promise<UserInfo['context'] | null> {
  // Through a resolved promise, so a throw or a non-promise answer ends up in the catch below.
  return Promise.resolve()
    .then(() => canSendAuthenticatedRequests())
    .then(async canSend => {
      if (!canSend) {
        return null;
      }
      const result = await getUrqlClient().query(UserContextDocument, {}).toPromise();
      const userContext = result.data?.userContext;
      const context = userContext ? toUserInfoContext(userContext) : null;
      if (context) {
        rememberUserContext(context);
      }
      return context;
    })
    .catch(() => null);
}

/**
 * The root route's loader: starts reading the user context at the same moment as the page's own
 * loader, instead of after it. The layouts render only once every matched loader has finished, so
 * the user provider inside them would otherwise send its read last. It returns at once: nothing
 * waits for this read here.
 */
export function rootLoader(): null {
  // Started a tick later: this loader belongs to the root route, and an error here would replace
  // every page with the root's error screen. readLoaderUserContext swallows its failures.
  void Promise.resolve().then(readLoaderUserContext);
  return null;
}

/** The root loader only starts a read: running it again on a navigation would gain nothing. */
export const shouldRevalidateRoot: ShouldRevalidateFunction = () => false;
