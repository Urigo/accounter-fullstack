import { useContext } from 'react';
import { UserContext } from '@/providers/user-provider.js';

/**
 * The businesses the user reads as, for an `ownerIds` filter: all of them, not just the first (a
 * narrower filter would hide the other scoped businesses' records). With no scope, or before the
 * user context is there, it is undefined so the filter is omitted (RLS still applies).
 */
export function useOwnerScopeIds(): string[] | undefined {
  const { userContext } = useContext(UserContext);
  const activeReadScope = userContext?.context.activeReadScope;

  return activeReadScope?.length ? activeReadScope : undefined;
}
