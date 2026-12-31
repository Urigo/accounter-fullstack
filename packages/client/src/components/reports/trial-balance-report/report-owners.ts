import { useContext, useMemo } from 'react';
import { UserContext, type UserInfo } from '../../../providers/user-context.js';
import type { TrialBalanceReportFilters } from './trial-balance-report-filters.js';

/**
 * The request's active business, as the server picks it (`resolveWriteTargetBusinessId`): the
 * user's primary business, their first membership, while it is in scope, else the first in scope.
 * The yearly ledger is of this business. It is not always `adminBusinessId`, which is the first in
 * scope, in the order the businesses were picked.
 */
export function activeBusinessIdOf(
  context: Pick<UserInfo['context'], 'memberships' | 'activeReadScope'> | undefined,
): string | undefined {
  const primary = context?.memberships[0]?.businessId;
  const scope = context?.activeReadScope ?? [];
  return primary && (scope.length === 0 || scope.includes(primary)) ? primary : scope[0];
}

export function useActiveBusinessId(): string | undefined {
  const { userContext } = useContext(UserContext);
  return activeBusinessIdOf(userContext?.context);
}

/** The filter with the business it is of: the owners chosen, or the active business when none is. */
export function withOwners(
  filter: TrialBalanceReportFilters,
  activeBusinessId: string | undefined,
): TrialBalanceReportFilters {
  return filter.ownerIds?.length || !activeBusinessId
    ? filter
    : { ...filter, ownerIds: [activeBusinessId] };
}

/**
 * {@link withOwners} for the signed-in user. The report's rows, account cards and exports all take
 * this filter, so they are of the same books.
 */
export function useFilterWithOwners(filter: TrialBalanceReportFilters): TrialBalanceReportFilters {
  const activeBusinessId = useActiveBusinessId();
  return useMemo(() => withOwners(filter, activeBusinessId), [filter, activeBusinessId]);
}
