import type { BusinessSummary } from '../../shared/types.js';
import type { VaultAccount } from './api.js';

/** The business an account is uploaded to, or undefined when it is ignored or still undecided. */
export function businessOfAccount(
  account: Pick<VaultAccount, 'status' | 'businessId'>,
  businesses: readonly BusinessSummary[],
): BusinessSummary | undefined {
  if (account.status !== 'accepted') return undefined;
  return businesses.find(b => b.id === account.businessId);
}

/**
 * True while the user still has to say where an account goes: a run stops at it and asks. That is
 * also an accepted account whose business is no longer in the vault.
 */
export function needsDecision(
  account: Pick<VaultAccount, 'status' | 'businessId'>,
  businesses: readonly BusinessSummary[],
): boolean {
  return account.status !== 'ignored' && !businessOfAccount(account, businesses);
}
