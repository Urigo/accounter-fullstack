import type { AccountRecord, Business, Vault } from './vault.js';

/** What the app calls a business Accounter hasn't named yet. */
export const UNNAMED_BUSINESS = 'Your Accounter business';

export function businessName(business: Pick<Business, 'name'>): string {
  return business.name || UNNAMED_BUSINESS;
}

/**
 * The business an account is uploaded to, or undefined while the user still has to choose one:
 * the account is not accepted, was never given a business, or its business was removed.
 */
export function businessOf(
  vault: Pick<Vault, 'businesses'>,
  record: Pick<AccountRecord, 'status' | 'businessId'>,
): Business | undefined {
  if (record.status !== 'accepted') return undefined;
  return vault.businesses.find(b => b.id === record.businessId);
}

/**
 * A vault used to hold one API key, in its settings, and every accepted account was uploaded with
 * it. That key becomes the vault's first business, and the accepted accounts go to it, so a run
 * uploads exactly what it did before.
 *
 * The old setting is removed rather than kept for older versions of this app: they would upload
 * every accepted account with it, including those the user has since sent to another business.
 *
 * Returns the vault unchanged (the same object) when it has no such key.
 */
export function migrateSingleApiKey(vault: Vault, businessId: string): Vault {
  const { apiKey, ...settings } = vault.settings;
  if (apiKey === undefined) return vault;
  if (!apiKey) return { ...vault, settings };
  return {
    ...vault,
    settings,
    businesses: [...vault.businesses, { id: businessId, apiKey }],
    accountRecords: vault.accountRecords.map(record =>
      record.status === 'accepted' && !record.businessId ? { ...record, businessId } : record,
    ),
  };
}

/** Removes a business. Its accounts go nowhere until the user chooses again, so runs ask. */
export function withoutBusiness(vault: Vault, id: string): Vault {
  return {
    ...vault,
    businesses: vault.businesses.filter(b => b.id !== id),
    accountRecords: vault.accountRecords.map(record => {
      if (record.businessId !== id) return record;
      const { businessId: _removed, ...rest } = record;
      return record.status === 'accepted' ? { ...rest, status: 'pending' as const } : rest;
    }),
  };
}
