import type { Injector } from 'graphql-modules';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';

/**
 * The businesses whose books a year-end ledger report covers. The trial balance and the yearly
 * ledger are compared account by account, so both ask here and never decide on their own.
 *
 * - The businesses the caller named, each once. Several give one combined report.
 * - None named: the request's active business, and that one alone, however many the caller can
 *   read. Never every business in the read scope: their books added up are nobody's trial balance.
 */
export async function resolveLedgerReportOwners(
  injector: Injector,
  requestedOwnerIds?: readonly string[] | null,
): Promise<string[]> {
  if (requestedOwnerIds?.length) {
    return [...new Set(requestedOwnerIds)];
  }
  const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  return [ownerId];
}
