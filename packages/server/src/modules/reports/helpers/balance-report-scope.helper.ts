import type { Injector } from 'graphql-modules';
import type { BalanceReportFilters } from '../../../__generated__/types.js';
import { getFinancialAccountsBusinessesIds } from '../../admin-context/helpers/admin-context.helper.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';

/**
 * The business a report is about. An explicit owner is validated against the read scope (throws if
 * out of scope); blank or omitted defaults to the primary business.
 */
async function resolveReportOwner(
  injector: Injector,
  ownerId: string | null | undefined,
): Promise<string> {
  const trimmedOwnerId = ownerId?.trim();
  if (trimmedOwnerId) {
    await injector.get(ScopeProvider).getReadScope([trimmedOwnerId]);
    return trimmedOwnerId;
  }
  return (await injector.get(AdminContextProvider).getVerifiedAdminContext()).ownerId;
}

/** The business a report is about, and the counterparties whose transactions it leaves out. */
export type ReportScope = { ownerId: string; internalBusinessIds: string[] | null };

export async function resolveReportScope(
  injector: Injector,
  filters: Pick<
    BalanceReportFilters,
    'ownerId' | 'includeInternalTransfers' | 'internalBusinessIds'
  > = {},
): Promise<ReportScope> {
  const ownerId = await resolveReportOwner(injector, filters.ownerId);
  if (filters.includeInternalTransfers) {
    return { ownerId, internalBusinessIds: null };
  }
  if (filters.internalBusinessIds) {
    return { ownerId, internalBusinessIds: [...filters.internalBusinessIds] };
  }
  const context = await injector
    .get(AdminContextProvider)
    .adminContextByOwnerIdLoader.load(ownerId);
  return {
    ownerId,
    internalBusinessIds: context ? getFinancialAccountsBusinessesIds(context) : null,
  };
}
