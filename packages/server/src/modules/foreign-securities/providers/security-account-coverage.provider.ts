import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import type {
  IGetAccountsLastReadDatesQuery,
  IGetAccountsLastReadDatesResult,
} from '../__generated__/security-account-coverage.types.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';

/**
 * How far the bank data of each securities account goes: the last day it is known to have been
 * read on, which is the later of its last recorded scrape and its last execution of any kind. Only
 * accounts that traded or were scraped between the two dates, so an account closed before them is
 * not listed.
 *
 * RLS scopes both tables.
 */
const getAccountsLastReadDates = sql<IGetAccountsLastReadDatesQuery>`
  SELECT
    seen.bank_number AS "bank_number!",
    seen.branch_number AS "branch_number!",
    seen.account_number AS "account_number!",
    max(seen.day) AS "last_read_date!"
  FROM (
    SELECT t.bank_number, t.branch_number, t.account_number, t.trade_date AS day
    FROM accounter_schema.poalim_securities_transactions t
    WHERE t.owner_id = $ownerId!
    UNION ALL
    SELECT s.bank_number, s.branch_number, s.account_number, s.as_of_date AS day
    FROM accounter_schema.poalim_security_balance_scrapes s
    WHERE s.owner_id = $ownerId!
  ) seen
  GROUP BY seen.bank_number, seen.branch_number, seen.account_number
  HAVING bool_or(seen.day BETWEEN $fromDate! AND $toDate!)
  ORDER BY 1, 2, 3;
`;

export type SecurityAccountLastRead = IGetAccountsLastReadDatesResult;

/** Tells whether the ingested executions of a period can be complete. */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class SecurityAccountCoverageProvider {
  constructor(private db: TenantAwareDBClient) {}

  /**
   * The owner's securities accounts that were active between the two dates, each with the last day
   * its bank data is known to reach.
   */
  public async getAccountsLastReadDates(params: {
    ownerId: string;
    fromDate: TimelessDateString;
    toDate: TimelessDateString;
  }): Promise<SecurityAccountLastRead[]> {
    return getAccountsLastReadDates.run(params, this.db);
  }
}
