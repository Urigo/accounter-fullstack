import type { ShouldRevalidateFunction } from 'react-router-dom';
import { UserContextDocument } from '../../gql/graphql.js';
import { canSendAuthenticatedRequests, getUrqlClient } from '../../providers/urql.js';

/**
 * Starts the user context request beside the page's loader. The providers that read it render
 * only once every loader of the route has finished, so on its own the request went out after the
 * page's data had arrived, and the page waited for both, one after the other.
 *
 * The answer lands in the lookup cache (`lookupCacheExchange`), where the provider's `useQuery`
 * finds it; if the provider asks first, urql shares the request in flight. Nothing is sent without
 * a session: the request would only start the login flow, for a screen that has not asked yet.
 */
export function rootLoader(): null {
  // Started a tick later and every failure swallowed: this loader belongs to the root route, and
  // an error here would replace every page with the root's error screen.
  void Promise.resolve()
    .then(() => canSendAuthenticatedRequests())
    .then(canSend => {
      if (canSend) {
        // The provider reads it with the same (empty) variables, so the request is the same one.
        return getUrqlClient().query(UserContextDocument, {}).toPromise();
      }
      return undefined;
    })
    // The provider reads it again and reports a failure itself.
    .catch(() => undefined);
  return null;
}

/** Once per app load: the provider keeps the user context up to date after that. */
export const shouldRevalidateRoot: ShouldRevalidateFunction = () => false;
