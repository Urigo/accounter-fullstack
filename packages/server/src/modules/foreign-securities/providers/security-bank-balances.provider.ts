import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import type {
  IGetBusinessIdsWithPoalimKeyQuery,
  IGetLatestBankBalancesByBusinessIdsQuery,
  IGetLatestBankBalancesByBusinessIdsResult,
  IGetSecurityBalanceAccountLatestDatesQuery,
} from '../__generated__/security-bank-balances.types.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { ownedAccountKey } from '../helpers/security-bank-balance.helper.js';

/**
 * The rows of each account's latest day for each of the security businesses: a business can be
 * known by several Poalim keys, so its rows are found through the identifier bridge, on the
 * owner as well as the key (a key is only unique within one tenant). RLS scopes both tables.
 */
const getLatestBankBalancesByBusinessIds = sql<IGetLatestBankBalancesByBusinessIdsQuery>`
  SELECT
    ranked.security_business_id,
    ranked.owner_id,
    ranked.bank_number,
    ranked.branch_number,
    ranked.account_number,
    ranked.security_key,
    ranked.as_of_date,
    ranked.scraped_at,
    ranked.units,
    ranked.morning_units,
    ranked.last_rate,
    ranked.average_price,
    ranked.value,
    ranked.value_ils,
    ranked.average_price_value,
    ranked.currency_code
  FROM (
    SELECT
      si.business_id AS security_business_id,
      b.owner_id,
      b.bank_number,
      b.branch_number,
      b.account_number,
      b.security_key,
      b.as_of_date,
      b.scraped_at,
      b.units,
      b.morning_units,
      b.last_rate,
      b.average_price,
      b.value,
      b.value_ils,
      b.average_price_value,
      b.currency_code,
      rank() OVER (
        PARTITION BY si.business_id, b.owner_id, b.bank_number, b.branch_number, b.account_number
        ORDER BY b.as_of_date DESC
      ) AS day_rank
    FROM accounter_schema.poalim_security_balances b
    JOIN accounter_schema.security_identifiers si
      ON si.owner_id = b.owner_id
      AND si.identifier_type = 'POALIM_SECURITY_KEY'
      AND si.identifier_value = b.security_key
    WHERE si.business_id = ANY($businessIds!)
  ) ranked
  WHERE ranked.day_rank = 1;
`;

/** Each account's latest recorded scrape day, including scrapes that listed no holding. */
const getSecurityBalanceAccountLatestDates = sql<IGetSecurityBalanceAccountLatestDatesQuery>`
  SELECT
    owner_id,
    bank_number,
    branch_number,
    account_number,
    max(as_of_date) AS latest_as_of_date
  FROM accounter_schema.poalim_security_balance_scrapes
  GROUP BY owner_id, bank_number, branch_number, account_number;
`;

/** The security businesses, of these, the bank's rows can be found for: those with a Poalim key. */
const getBusinessIdsWithPoalimKey = sql<IGetBusinessIdsWithPoalimKeyQuery>`
  SELECT DISTINCT business_id
  FROM accounter_schema.security_identifiers
  WHERE identifier_type = 'POALIM_SECURITY_KEY'
    AND business_id = ANY($businessIds!);
`;

export type LatestBankBalanceRow = IGetLatestBankBalancesByBusinessIdsResult;

/** A security business's latest bank rows, and whether its rows could be found at all. */
export type SecurityBankBalanceRows = {
  rows: LatestBankBalanceRow[];
  /**
   * Whether the business has a Poalim key. Without one its rows are never found, so their absence
   * says nothing about what the bank holds.
   */
  hasPoalimKey: boolean;
};

/**
 * The bank's own per-holding figures of Poalim securities accounts (`poalim_security_balances`),
 * for comparing with the positions the executions add up to.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class SecurityBankBalancesProvider {
  constructor(private db: TenantAwareDBClient) {}

  private async batchLatestBalancesByBusinessIds(
    businessIds: readonly string[],
  ): Promise<SecurityBankBalanceRows[]> {
    const uniqueIds = [...new Set(businessIds)];
    const [rows, keyed] = await Promise.all([
      getLatestBankBalancesByBusinessIds.run({ businessIds: uniqueIds }, this.db),
      getBusinessIdsWithPoalimKey.run({ businessIds: uniqueIds }, this.db),
    ]);
    const keyedIds = new Set(keyed.map(row => row.business_id));
    const byBusinessId = new Map<string, LatestBankBalanceRow[]>();
    for (const row of rows) {
      const group = byBusinessId.get(row.security_business_id);
      if (group) {
        group.push(row);
      } else {
        byBusinessId.set(row.security_business_id, [row]);
      }
    }
    return businessIds.map(businessId => ({
      rows: byBusinessId.get(businessId) ?? [],
      hasPoalimKey: keyedIds.has(businessId),
    }));
  }

  /** A security business's rows on each account's latest day for it, and whether it has a Poalim key. */
  public latestBalancesByBusinessIdLoader = new DataLoader((businessIds: readonly string[]) =>
    this.batchLatestBalancesByBusinessIds(businessIds),
  );

  private accountLatestDatesPromise: Promise<Map<string, TimelessDateString>> | null = null;

  /**
   * Each account's latest recorded scrape day, keyed by `ownedAccountKey`, also when that scrape
   * listed nothing. Cached per request.
   */
  public getAccountLatestDates(): Promise<Map<string, TimelessDateString>> {
    this.accountLatestDatesPromise ??= getSecurityBalanceAccountLatestDates
      .run(undefined, this.db)
      .then(rows => {
        const latestDates = new Map<string, TimelessDateString>();
        for (const row of rows) {
          if (row.latest_as_of_date == null) {
            continue;
          }
          latestDates.set(
            ownedAccountKey(row.owner_id, {
              bankNumber: row.bank_number,
              branchNumber: row.branch_number,
              accountNumber: row.account_number,
            }),
            row.latest_as_of_date,
          );
        }
        return latestDates;
      });
    return this.accountLatestDatesPromise;
  }
}
