import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import {
  accountsNotSetUpError,
  findMissingAccounts,
  type AccountSetupRule,
  type UploadedAccountRef,
} from '../helpers/account-setup.helper.js';
import type { IGetScraperUploadAccountsQuery } from '../types.js';

/**
 * The accounts stored under the given numbers, with their bank details if they have any. No
 * owner filter: row-level security limits this to the accounts the insert triggers can see,
 * which run the same `SELECT` under the same policy.
 */
const getScraperUploadAccounts = sql<IGetScraperUploadAccountsQuery>`
  SELECT fa.account_number, fa.type, fa.owner, fa.owner_id,
    fba.bank_number AS "bank_number?", fba.branch_number AS "branch_number?"
  FROM accounter_schema.financial_accounts fa
  LEFT JOIN accounter_schema.financial_bank_accounts fba ON fba.id = fa.id
  WHERE fa.account_number IN $$accountNumbers;`;

/**
 * Checks that the accounts an upload names are set up, before anything is stored.
 *
 * Each source's insert trigger looks up the account of every row it stores and fails when there
 * is none. That failure cannot reach the scraper: a trigger's message may quote uploaded data, so
 * `toScraperUploadError` sends only "a database trigger or function rejected the data". Checked
 * here first instead, the scraper learns which accounts are missing and what to do.
 *
 * The rule passed in mirrors how the source's trigger finds the account. Bank accounts are also
 * matched on their bank and branch, which the triggers do not check.
 */
@Injectable({
  scope: Scope.Operation,
})
export class ScraperAccountSetupProvider {
  constructor(
    private db: TenantAwareDBClient,
    private authContextProvider: AuthContextProvider,
  ) {}

  async assertAccountsSetUp(
    rule: AccountSetupRule,
    refs: readonly UploadedAccountRef[],
  ): Promise<void> {
    if (refs.length === 0) return;
    const accountNumbers = [
      ...new Set(refs.map(r => r.number).filter((n): n is string => n != null)),
    ];
    const stored =
      accountNumbers.length === 0
        ? []
        : await getScraperUploadAccounts.run({ accountNumbers }, this.db);
    const missing = findMissingAccounts(refs, stored, rule);
    if (missing.length === 0) return;
    // The API key's business: where the scraper sends the user to create the missing accounts.
    const authContext = await this.authContextProvider.getAuthContext();
    throw accountsNotSetUpError(rule, missing, authContext?.tenant.businessId);
  }
}
