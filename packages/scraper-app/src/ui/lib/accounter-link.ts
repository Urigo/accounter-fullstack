import type { MissingAccount } from '../../shared/ws-protocol.js';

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
  let base: URL;
  try {
    // A trailing slash makes the business path relative to the whole address, so an Accounter
    // served under a sub-path keeps it.
    base = new URL(accounterWebUrl.endsWith('/') ? accounterWebUrl : `${accounterWebUrl}/`);
  } catch {
    return null;
  }
  if (base.protocol !== 'http:' && base.protocol !== 'https:') return null;

  const url = new URL(`businesses/${encodeURIComponent(businessId)}`, base);
  const params = new URLSearchParams({
    tab: 'accounts',
    newAccount: '1',
    type: account.type,
    number: account.number,
    name: account.suggestedName,
  });
  if (account.bankNumber !== null) params.set('bankNumber', String(account.bankNumber));
  if (account.branchNumber !== null) params.set('branchNumber', String(account.branchNumber));
  if (account.currencies.length > 0) params.set('currencies', account.currencies.join(','));
  url.search = params.toString();
  return url.toString();
}
