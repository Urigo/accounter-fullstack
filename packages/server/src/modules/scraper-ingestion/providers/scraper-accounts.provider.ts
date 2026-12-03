import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import type { ScraperAccountInput, ScraperAccountsSetUp } from '../../../__generated__/types.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import type { MissingAccountType } from '../helpers/account-not-set-up.helper.js';
import type { IGetFinancialAccountsByNumbersQuery } from '../types.js';

/** More than any one scrape finds; keeps one check to a single short query per type. */
export const MAX_ACCOUNTS_PER_CHECK = 200;

/** The business's accounts among the given numbers, as the insert triggers look them up. */
const getFinancialAccountsByNumbers = sql<IGetFinancialAccountsByNumbersQuery>`
  SELECT account_number, type
  FROM accounter_schema.financial_accounts
  WHERE owner_id = $ownerId AND account_number IN $$accountNumbers;`;

/**
 * Which of a business's accounts and cards are set up in Accounter. The upload checks and the
 * scraper's pre-check (`scraperAccountsSetUp`) both go through here, so they cannot disagree.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class ScraperAccountsProvider {
  constructor(
    private db: TenantAwareDBClient,
    private authContextProvider: AuthContextProvider,
  ) {}

  /**
   * The scraper's pre-check: which of the accounts it found the API key's business would be
   * refused for on upload. The business is the API key's own, never one named in the input.
   */
  async accountsSetUp(accounts: readonly ScraperAccountInput[]): Promise<ScraperAccountsSetUp> {
    if (accounts.length > MAX_ACCOUNTS_PER_CHECK) {
      throw new GraphQLError(`Check at most ${MAX_ACCOUNTS_PER_CHECK} accounts at a time`, {
        extensions: { code: 'BAD_USER_INPUT' },
      });
    }
    const authContext = await this.authContextProvider.getAuthContext();
    const businessId = authContext?.tenant.businessId;
    if (!businessId) {
      throw new GraphQLError('No business is selected for this API key', {
        extensions: { code: 'FORBIDDEN' },
      });
    }

    const missing = new Set<string>();
    for (const type of ['BANK_ACCOUNT', 'CREDIT_CARD'] as const) {
      const numbers = accounts.filter(a => a.accountType === type).map(a => a.accountNumber);
      for (const number of await this.missingAccounts(businessId, numbers, type)) {
        missing.add(`${type}:${number}`);
      }
    }

    const seen = new Set<string>();
    return {
      businessId,
      missing: accounts.filter(a => {
        const key = `${a.accountType}:${a.accountNumber}`;
        if (!missing.has(key) || seen.has(key)) return false;
        seen.add(key);
        return true;
      }),
    };
  }

  /**
   * The numbers, de-duplicated and in input order, that the business has no account of the
   * given type for. An account set up with another type counts as missing: its insert
   * trigger looks it up by type too.
   */
  async missingAccounts(
    ownerId: string,
    numbers: readonly string[],
    type: MissingAccountType,
  ): Promise<string[]> {
    const accountNumbers = [...new Set(numbers)];
    if (accountNumbers.length === 0) return [];
    const found = await getFinancialAccountsByNumbers.run({ ownerId, accountNumbers }, this.db);
    return accountNumbers.filter(
      number => !found.some(a => a.account_number === number && a.type === type),
    );
  }
}
