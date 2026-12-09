import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import type {
  ScraperAccountInput,
  ScraperAccountSource,
  ScraperAccountsSetUp,
  ScraperMissingAccount,
} from '../../../__generated__/types.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import {
  accountsNotSetUpError,
  findMissingAccounts,
  leumiAccountSetup,
  type AccountSetupRule,
  type MissingAccount,
  type ScraperAccountKind,
  type UploadedAccountRef,
} from '../helpers/account-setup.helper.js';
import type { IGetScraperUploadAccountsQuery } from '../types.js';

/** More than any one scrape finds; keeps one pre-check to a few short queries. */
export const MAX_ACCOUNTS_PER_CHECK = 200;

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

/** The rule and refs a source's uploads check these accounts with. */
function uploadCheckFor(
  source: ScraperAccountSource,
  type: ScraperAccountKind,
  ownerId: string,
  numbers: readonly string[],
): { rule: AccountSetupRule; refs: UploadedAccountRef[] } {
  switch (source) {
    case 'LEUMI':
      return leumiAccountSetup(type, ownerId, numbers);
  }
}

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

  /** The refs that are not set up under `rule`, and why. */
  async findMissingAccounts(
    rule: AccountSetupRule,
    refs: readonly UploadedAccountRef[],
  ): Promise<MissingAccount[]> {
    if (refs.length === 0) return [];
    const accountNumbers = [
      ...new Set(refs.map(r => r.number).filter((n): n is string => n != null)),
    ];
    const stored =
      accountNumbers.length === 0
        ? []
        : await getScraperUploadAccounts.run({ accountNumbers }, this.db);
    return findMissingAccounts(refs, stored, rule);
  }

  async assertAccountsSetUp(
    rule: AccountSetupRule,
    refs: readonly UploadedAccountRef[],
  ): Promise<void> {
    const missing = await this.findMissingAccounts(rule, refs);
    if (missing.length === 0) return;
    // The API key's business: where the scraper sends the user to create the missing accounts.
    const authContext = await this.authContextProvider.getAuthContext();
    throw accountsNotSetUpError(rule, missing, authContext?.tenant.businessId);
  }

  /**
   * The scraper's pre-check: which of the accounts it found an upload from `source` would be
   * refused for, and why, without uploading anything. It checks them exactly as that source's
   * uploads do. The business is the API key's own, never one named in the input.
   */
  async accountsSetUp(
    source: ScraperAccountSource,
    accounts: readonly ScraperAccountInput[],
  ): Promise<ScraperAccountsSetUp> {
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

    const missing: ScraperMissingAccount[] = [];
    for (const type of ['BANK_ACCOUNT', 'CREDIT_CARD'] as const) {
      const numbers = [
        ...new Set(accounts.filter(a => a.accountType === type).map(a => a.accountNumber)),
      ];
      if (numbers.length === 0) continue;
      const { rule, refs } = uploadCheckFor(source, type, businessId, numbers);
      for (const account of await this.findMissingAccounts(rule, refs)) {
        if (account.accountNumber == null) continue;
        missing.push({
          accountNumber: account.accountNumber,
          accountType: type,
          reason: account.reason,
          setUpAs: account.setUpAs ?? null,
        });
      }
    }

    // In input order, as the scraper listed them.
    const position = (a: ScraperMissingAccount) =>
      accounts.findIndex(
        input => input.accountNumber === a.accountNumber && input.accountType === a.accountType,
      );
    return { businessId, missing: missing.sort((a, b) => position(a) - position(b)) };
  }
}
