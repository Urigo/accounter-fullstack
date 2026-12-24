import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { graphql } from 'react-relay';
import { AccounterLoader } from '../components/common/loaders/loader.js';
import { authMode } from '../lib/auth-mode.js';
import { confirmSession } from '../lib/cookie-session.js';
import type {
  SignedInUserProviderQuery,
  SignedInUserProviderQuery$data,
} from '../relay/__generated__/SignedInUserProviderQuery.graphql.js';
import {
  readLookup,
  refreshLookup,
  useLookupQuery,
  type LookupError,
} from '../relay/lookup-query.js';
import {
  toUserInfoContext,
  UserContext,
  type SessionState,
  type User,
  type UserInfo,
} from './user-context.js';

const query = graphql`
  query SignedInUserProviderQuery {
    # Read in the same request as the user context, for the onboarding guard: one boot request
    # instead of two, the second of which waited for the first.
    viewer {
      email
      emailVerified
      status
      isSuperAdmin
      hasPendingInvitation
    }
    userContext {
      memberships {
        businessId
        role
        businessName
      }
      activeReadScope
      defaultLocalCurrency
      defaultCryptoConversionFiatCurrency
      ledgerLock
      financialAccountsBusinessesIds
      foreignSecuritiesBusinessId
      locality
    }
  }
`;

function toSessionState(
  data: SignedInUserProviderQuery$data | undefined,
  error: LookupError | undefined,
  fetching: boolean,
): SessionState {
  const viewerFailed =
    !!error &&
    (!!error.networkError ||
      !data ||
      error.graphQLErrors.some(graphQLError => graphQLError.path?.[0] === 'viewer'));
  return {
    loaded: !fetching && (!!data || !!error),
    error: viewerFailed ? error : undefined,
    viewer: data?.viewer ?? null,
  };
}

/**
 * Reads the user context again in the background: the providers swap the whole app for a loader
 * while their read says `fetching`, which this one does not. They follow the answer when it is in.
 */
const refreshUserContext = (): Promise<void> => refreshLookup<SignedInUserProviderQuery>(query, {});

/** The user context, for a route loader: the read the provider makes, shared with it. */
export const readUserContext = (): Promise<SignedInUserProviderQuery$data> =>
  readLookup<SignedInUserProviderQuery>(query, {});

type Defaults = SignedInUserProviderQuery$data['userContext'];

/**
 * The user context a provider hands to the app: `user`, with what the provider's latest read of
 * the user context (`data`, `fetching`) said.
 *
 * It is kept in step with the read while rendering, not by effects after it. The app comes back
 * in the very render that takes the loader away, and screens seed their filters from the user
 * context as they mount: an effect or two later they would already have started without it, or
 * on the one before.
 *
 * A read behind the loader (`fetching`) replaces the answer before it, which was for another
 * business scope or another identity, so that one is dropped as the loader appears. A re-read in
 * the background (`refreshUserContext`) does not set `fetching`, and a failed one brings no data:
 * both leave the context as it is.
 */
function useUserContextState(
  user: User | null,
  data: SignedInUserProviderQuery$data | undefined,
  fetching: boolean,
): {
  userContext: UserInfo | null;
  setUserContext: (userContext: UserInfo | null) => void;
} {
  // An answer the first render already has (the root loader's read, answered from the lookup store)
  // is taken here: the check below only sees reads that change after it.
  const [defaults, setDefaults] = useState<Defaults>(() =>
    !fetching && data ? data.userContext : null,
  );
  const [read, setRead] = useState({ data, fetching });
  if (read.data !== data || read.fetching !== fetching) {
    setRead({ data, fetching });
    if (fetching) {
      setDefaults(null);
    } else if (data) {
      setDefaults(data.userContext);
    }
  }

  const [userContext, setUserContext] = useState<UserInfo | null>(null);
  const [builtFrom, setBuiltFrom] = useState<{ user: User | null; defaults: Defaults }>({
    user: null,
    defaults: null,
  });
  if (builtFrom.user !== user || builtFrom.defaults !== defaults) {
    setBuiltFrom({ user, defaults });
    setUserContext(user && defaults ? { ...user, context: toUserInfoContext(defaults) } : null);
  }

  return { userContext, setUserContext };
}

/**
 * Reads the user context of whoever is signed in and gives it to the app, which waits behind a
 * loader for it. Loaded from a chunk of its own (`user-provider.tsx`).
 */
export function SignedInUserProvider({
  username,
  children,
}: {
  username: string;
  children?: ReactNode;
}): ReactNode {
  const [user, setUser] = useState<User>({ username });

  // Read again by itself in a new Relay store, with `fetching` set from that very render:
  // `setBusinessScope` starts a new store, and the server answers per business scope (the read
  // scope, and the single-business fields that exist only when the scope is one business).
  const [{ data, fetching, error }, readAgain] = useLookupQuery<SignedInUserProviderQuery>(
    query,
    {},
  );
  const session = useMemo(() => toSessionState(data, error, fetching), [data, error, fetching]);
  const { viewer } = session;
  useEffect(() => {
    if (authMode === 'sessions' && viewer) {
      confirmSession({ email: viewer.email ?? null });
    }
  }, [viewer]);
  const { userContext, setUserContext } = useUserContextState(user, data, fetching);

  useEffect(() => {
    if (username !== user.username) {
      setUser({ username });
      // Another identity, signed in without a reload (re-authentication in place). It is the same
      // store and the same request, so the app would stay up on the previous identity's screens.
      // Read by hand, it starts over behind the loader.
      readAgain();
    }
  }, [username, user, readAgain]);

  if (fetching) {
    return <AccounterLoader />;
  }

  return (
    <UserContext.Provider value={{ userContext, setUserContext, refreshUserContext, session }}>
      {children}
    </UserContext.Provider>
  );
}
