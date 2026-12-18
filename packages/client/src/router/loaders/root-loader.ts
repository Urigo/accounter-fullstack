import type { ShouldRevalidateFunction } from 'react-router-dom';
import { UserContextDocument } from '../../gql/graphql.js';
import { canSendAuthenticatedRequests, getUrqlClient } from '../../providers/urql.js';
import { toUserInfoContext, type UserInfo } from '../../providers/user-provider.js';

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
      return userContext ? toUserInfoContext(userContext) : null;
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
