import type { AccountRecord, Business, Vault } from '../../vault.js';

/** Where a test's accounts go when it doesn't matter which business that is. */
export const BUSINESS: Business = { id: 'biz-1', name: 'Example Ltd', apiKey: 'key-1' };

/** A vault's accounts as `checkAccounts` reads them, the accepted ones going to `BUSINESS`. */
export function vaultOf(
  records: readonly AccountRecord[],
): Pick<Vault, 'accountRecords' | 'businesses'> {
  return {
    businesses: [BUSINESS],
    accountRecords: records.map(record =>
      record.status === 'accepted' ? { businessId: BUSINESS.id, ...record } : record,
    ),
  };
}
