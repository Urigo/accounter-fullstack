import type { MissingAccount } from '../../shared/ws-protocol.js';

/**
 * `path` inside the Accounter web app, or `null` when `accounterWebUrl` isn't a usable http(s)
 * address.
 */
function accounterPageUrl(accounterWebUrl: string, path: string): URL | null {
  let base: URL;
  try {
    base = new URL(accounterWebUrl);
  } catch {
    return null;
  }
  if (base.protocol !== 'http:' && base.protocol !== 'https:') return null;
  // A trailing slash on the path makes the page path relative to all of it, so an Accounter
  // served under a sub-path keeps it. A query or fragment in the address has no place in the link.
  base.search = '';
  base.hash = '';
  if (!base.pathname.endsWith('/')) base.pathname = `${base.pathname}/`;
  return new URL(path, base);
}

/**
 * The business's accounts tab in the Accounter web app, or `null` when `accounterWebUrl` isn't a
 * usable http(s) address.
 */
function accountsTabUrl(accounterWebUrl: string, businessId: string): URL | null {
  const url = accounterPageUrl(accounterWebUrl, `businesses/${encodeURIComponent(businessId)}`);
  if (!url) return null;
  url.search = new URLSearchParams({ tab: 'accounts' }).toString();
  return url;
}

/**
 * The charge's page in the Accounter web app, where a scraped row can be seen with the rest of its
 * charge. `null` when the address isn't usable.
 */
export function buildChargeUrl(accounterWebUrl: string, chargeId: string): string | null {
  return (
    accounterPageUrl(accounterWebUrl, `charges/${encodeURIComponent(chargeId)}`)?.toString() ?? null
  );
}

/**
 * A link to the business's accounts tab in the Accounter web app, where an account that is set
 * up with the wrong bank details can be corrected. `null` when the address isn't usable.
 */
export function buildAccountsTabUrl(accounterWebUrl: string, businessId: string): string | null {
  return accountsTabUrl(accounterWebUrl, businessId)?.toString() ?? null;
}

/**
 * A link into the Accounter web app that opens its "New Account" dialog filled in with what the
 * scraper knows about `account`, on the accounts tab of the business the API key uploads for.
 * Accounter reads these params in `packages/client/src/components/financial-accounts/
 * account-prefill-params.ts`; the two must agree. The account is only created once the user
 * submits that form, signed in as themselves.
 *
 * `null` when `accounterWebUrl` isn't a usable http(s) address.
 */
export function buildCreateAccountUrl(
  accounterWebUrl: string,
  businessId: string,
  account: MissingAccount,
): string | null {
  const url = accountsTabUrl(accounterWebUrl, businessId);
  if (!url) return null;

  const params = url.searchParams;
  params.set('newAccount', '1');
  params.set('type', account.type);
  params.set('number', account.number);
  params.set('name', account.suggestedName);
  if (account.bankNumber !== null) params.set('bankNumber', String(account.bankNumber));
  if (account.branchNumber !== null) params.set('branchNumber', String(account.branchNumber));
  if (account.currencies.length > 0) params.set('currencies', account.currencies.join(','));
  return url.toString();
}
