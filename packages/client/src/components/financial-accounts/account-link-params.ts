/**
 * The link to an existing account's "Edit Account" dialog, with a row added for each currency it
 * has no tax category for yet. A ledger that is missing one links here:
 *
 *   /businesses/<businessId>?tab=accounts&editAccount=<accountId>&currencies=USD
 *
 * Kept apart from `account-prefill-params.ts`, which reads these links: the router imports this
 * module, so it must not import the generated GraphQL module at runtime.
 */
export const EDIT_ACCOUNT_PARAM = 'editAccount';

/** The search of the link to an account's edit dialog, with a row for each of `currencies` */
export function editAccountSearch(accountId: string, currencies: readonly string[] = []): string {
  const params = new URLSearchParams({ tab: 'accounts', [EDIT_ACCOUNT_PARAM]: accountId });
  if (currencies.length > 0) params.set('currencies', currencies.join(','));
  return params.toString();
}
