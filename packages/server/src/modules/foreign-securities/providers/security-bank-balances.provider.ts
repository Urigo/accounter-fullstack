import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import type {
  IGetLatestBankBalancesByBusinessIdsQuery,
  IGetLatestBankBalancesByBusinessIdsResult,
  IGetOwnedBankAccountsQuery,
} from '../__generated__/security-bank-balances.types.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { ownedAccountKey, type BankBalanceRow } from '../helpers/security-bank-balance.helper.js';

/**
 * In one statement, so both come from the same snapshot of the data: each account's latest
 * recorded scrape day (`kind` 'scrape', one row per account, also when that scrape listed
 * nothing), and the rows of each account's latest day for each of the security businesses (`kind`
 * 'balance'). Read apart, an upload committing in between could pair yesterday's rows with
 * today's scrape and report a holding today's scrape lists as no longer listed.
 *
 * A business can be known by several Poalim keys, so its rows are found through the identifier
 * bridge, on the owner as well as the key (a key is only unique within one tenant). RLS scopes
 * every table.
 */
const getLatestBankBalancesByBusinessIds = sql<IGetLatestBankBalancesByBusinessIdsQuery>`
  SELECT
    'scrape' AS "kind!",
    NULL::UUID AS security_business_id,
    s.owner_id AS "owner_id!",
    s.bank_number AS "bank_number!",
    s.branch_number AS "branch_number!",
    s.account_number AS "account_number!",
    NULL::TEXT AS security_key,
    max(s.as_of_date) AS "as_of_date!",
    NULL::TIMESTAMPTZ AS scraped_at,
    NULL::NUMERIC AS units,
    NULL::NUMERIC AS morning_units,
    NULL::NUMERIC AS last_rate,
    NULL::NUMERIC AS average_price,
    NULL::NUMERIC AS value,
    NULL::NUMERIC AS value_ils,
    NULL::NUMERIC AS average_price_value,
    NULL::TEXT AS currency_code,
    NULL::BOOLEAN AS listed
  FROM accounter_schema.poalim_security_balance_scrapes s
  GROUP BY s.owner_id, s.bank_number, s.branch_number, s.account_number
  UNION ALL
  SELECT
    'balance' AS kind,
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
    ranked.currency_code,
    ranked.listed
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
      b.listed,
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

/**
 * Every bank account the request can see, with the business that owns it. Several businesses in a
 * read scope can each have an account with the same bank, branch and number, so an account is
 * only told apart by its owner as well.
 */
const getOwnedBankAccounts = sql<IGetOwnedBankAccountsQuery>`
  SELECT fa.id, fa.owner_id, fa.account_number, fba.bank_number, fba.branch_number
  FROM accounter_schema.financial_accounts fa
  JOIN accounter_schema.financial_bank_accounts fba ON fba.id = fa.id;
`;

/** A security business's latest bank rows, with the scrape days they were read together with. */
export type SecurityBankBalanceReading = {
  /** The rows of each account's latest day for the business. */
  rows: BankBalanceRow[];
  /**
   * Each account's latest recorded scrape day, keyed by `ownedAccountKey`, also when that scrape
   * listed nothing. Read in the same statement as `rows`.
   */
  accountLatestDates: Map<string, TimelessDateString>;
};

/** A balance row of the statement, with the columns only scrape rows leave empty filled in. */
function toBalanceRow(
  row: IGetLatestBankBalancesByBusinessIdsResult,
): (BankBalanceRow & { security_business_id: string }) | null {
  const { security_business_id, security_key, scraped_at, units, listed } = row;
  if (
    security_business_id == null ||
    security_key == null ||
    scraped_at == null ||
    units == null ||
    listed == null
  ) {
    return null;
  }
  return { ...row, security_business_id, security_key, scraped_at, units, listed };
}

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
  ): Promise<SecurityBankBalanceReading[]> {
    const result = await getLatestBankBalancesByBusinessIds.run(
      { businessIds: [...new Set(businessIds)] },
      this.db,
    );
    const accountLatestDates = new Map<string, TimelessDateString>();
    const byBusinessId = new Map<string, BankBalanceRow[]>();
    for (const row of result) {
      if (row.kind === 'scrape') {
        accountLatestDates.set(
          ownedAccountKey(row.owner_id, {
            bankNumber: row.bank_number,
            branchNumber: row.branch_number,
            accountNumber: row.account_number,
          }),
          row.as_of_date,
        );
        continue;
      }
      const balance = toBalanceRow(row);
      if (!balance) {
        continue;
      }
      const group = byBusinessId.get(balance.security_business_id);
      if (group) {
        group.push(balance);
      } else {
        byBusinessId.set(balance.security_business_id, [balance]);
      }
    }
    return businessIds.map(businessId => ({
      rows: byBusinessId.get(businessId) ?? [],
      accountLatestDates,
    }));
  }

  /**
   * A security business's rows on each account's latest day for it, and every account's latest
   * scrape day, from one snapshot.
   */
  public latestBalancesByBusinessIdLoader = new DataLoader((businessIds: readonly string[]) =>
    this.batchLatestBalancesByBusinessIds(businessIds),
  );

  private accountIdsByOwnedTuplePromise: Promise<Map<string, string>> | null = null;

  /**
   * Which financial account each owner's bank/branch/account triple is, keyed by
   * `ownedAccountKey`. Only accounts with a numeric account number can stand for a Poalim
   * account, as in `ForeignSecuritiesProvider.getFinancialAccountIdsByTuple`. Cached per request.
   */
  public getFinancialAccountIdsByOwnedTuple(): Promise<Map<string, string>> {
    this.accountIdsByOwnedTuplePromise ??= getOwnedBankAccounts
      .run(undefined, this.db)
      .then(accounts => {
        const accountIds = new Map<string, string>();
        for (const account of accounts) {
          const accountNumber = Number(account.account_number);
          if (!Number.isInteger(accountNumber)) {
            continue;
          }
          accountIds.set(
            ownedAccountKey(account.owner_id, {
              bankNumber: account.bank_number,
              branchNumber: account.branch_number,
              accountNumber,
            }),
            account.id,
          );
        }
        return accountIds;
      });
    return this.accountIdsByOwnedTuplePromise;
  }
}
