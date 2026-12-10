import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
// eslint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import type {
  IDeleteUnlistedPoalimSecurityBalancesQuery,
  IUpsertPoalimSecurityBalancesParams,
  IUpsertPoalimSecurityBalancesQuery,
} from '../__generated__/poalim-security-balances.types.js';
import type {
  PoalimSecurityBalancesAccountInput,
  PoalimSecurityBalancesUploadResult,
} from '../../../__generated__/types.js';
import { instantToTimelessDate } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';

/**
 * Stores a day's holdings. A conflicting row is replaced only by a strictly newer scrape, so an
 * older or repeated upload leaves the stored day as it is; `inserted` tells new rows from replaced
 * ones, and a row the WHERE kept is not returned at all.
 */
const upsertPoalimSecurityBalances = sql<IUpsertPoalimSecurityBalancesQuery>`
  INSERT INTO accounter_schema.poalim_security_balances (
    owner_id,
    bank_number,
    branch_number,
    account_number,
    security_key,
    as_of_date,
    scraped_at,
    units,
    morning_units,
    last_rate,
    base_rate,
    value,
    value_ils,
    average_price,
    average_price_value,
    currency_code,
    source,
    sub_account,
    delay_in_min
  )
  VALUES $$balances(
    ownerId,
    bankNumber,
    branchNumber,
    accountNumber,
    securityKey,
    asOfDate,
    scrapedAt,
    units,
    morningUnits,
    lastRate,
    baseRate,
    value,
    valueIls,
    averagePrice,
    averagePriceValue,
    currencyCode,
    source,
    subAccount,
    delayInMin
  )
  ON CONFLICT ON CONSTRAINT poalim_security_balances_natural_key DO UPDATE SET
    scraped_at = EXCLUDED.scraped_at,
    units = EXCLUDED.units,
    morning_units = EXCLUDED.morning_units,
    last_rate = EXCLUDED.last_rate,
    base_rate = EXCLUDED.base_rate,
    value = EXCLUDED.value,
    value_ils = EXCLUDED.value_ils,
    average_price = EXCLUDED.average_price,
    average_price_value = EXCLUDED.average_price_value,
    currency_code = EXCLUDED.currency_code,
    source = EXCLUDED.source,
    sub_account = EXCLUDED.sub_account,
    delay_in_min = EXCLUDED.delay_in_min,
    updated_at = now()
  WHERE EXCLUDED.scraped_at > poalim_security_balances.scraped_at
  RETURNING id, (xmax = 0) AS inserted;
`;

/**
 * Removes the holdings of one account and day that a newer scrape no longer lists: sold during
 * the day. Rows of a newer scrape than this one are kept, so a late, older upload never undoes it.
 */
const deleteUnlistedPoalimSecurityBalances = sql<IDeleteUnlistedPoalimSecurityBalancesQuery>`
  DELETE FROM accounter_schema.poalim_security_balances
  WHERE owner_id = $ownerId!
    AND bank_number = $bankNumber!
    AND branch_number = $branchNumber!
    AND account_number = $accountNumber!
    AND as_of_date = $asOfDate!
    AND scraped_at < $scrapedAt!
    AND NOT (security_key = ANY($securityKeys!))
  RETURNING id;
`;

/** Rows per INSERT: 19 parameters each, well inside Postgres' bind-parameter limit. */
const UPSERT_CHUNK_SIZE = 500;

type BalanceRow = IUpsertPoalimSecurityBalancesParams['balances'][number];

/** The day an account item stores its balances for, and the rows it stores. */
export type PreparedPoalimSecurityBalancesAccount = {
  bankNumber: number;
  branchNumber: number;
  accountNumber: number;
  scrapedAt: Date;
  asOfDate: TimelessDateString;
  /** The keys the account lists, the same order as `rows` */
  securityKeys: string[];
  rows: BalanceRow[];
};

/**
 * Turns one account item into the rows it stores. The day is the tenant's calendar day of the
 * scrape. A key listed twice in one account is refused: the bank's list cannot say which of the
 * two is the holding, and keeping either would silently lose the other.
 */
export function preparePoalimSecurityBalancesAccount(
  account: PoalimSecurityBalancesAccountInput,
  ownerId: string,
): PreparedPoalimSecurityBalancesAccount {
  const { bankNumber, branchNumber, accountNumber, scrapedAt } = account;
  if (!(scrapedAt instanceof Date) || Number.isNaN(scrapedAt.getTime())) {
    throw new GraphQLError(
      `Cannot upload Poalim security balances: account ${branchNumber}-${accountNumber} has an invalid scrapedAt`,
      { extensions: { code: 'BAD_USER_INPUT' } },
    );
  }
  const asOfDate = instantToTimelessDate(scrapedAt);

  const seen = new Set<string>();
  const rows: BalanceRow[] = [];
  for (const balance of account.balances) {
    if (seen.has(balance.securityKey)) {
      throw new GraphQLError(
        `Cannot upload Poalim security balances: account ${branchNumber}-${accountNumber} lists security key ${balance.securityKey} more than once`,
        { extensions: { code: 'BAD_USER_INPUT' } },
      );
    }
    seen.add(balance.securityKey);
    rows.push({
      ownerId,
      bankNumber,
      branchNumber,
      accountNumber,
      securityKey: balance.securityKey,
      asOfDate,
      scrapedAt,
      units: balance.units,
      morningUnits: balance.morningUnits ?? null,
      lastRate: balance.lastRate ?? null,
      baseRate: balance.baseRate ?? null,
      value: balance.value ?? null,
      valueIls: balance.valueIls ?? null,
      averagePrice: balance.averagePrice ?? null,
      averagePriceValue: balance.averagePriceValue ?? null,
      currencyCode: balance.currencyCode ?? null,
      source: balance.source ?? null,
      subAccount: balance.subAccount ?? null,
      delayInMin: balance.delayInMin ?? null,
    });
  }

  return {
    bankNumber,
    branchNumber,
    accountNumber,
    scrapedAt,
    asOfDate,
    securityKeys: [...seen],
    rows,
  };
}

@Injectable({
  scope: Scope.Operation,
})
export class PoalimSecurityBalancesProvider {
  constructor(
    private db: TenantAwareDBClient,
    private authContextProvider: AuthContextProvider,
  ) {}

  private async getBusinessId(): Promise<string | null> {
    const authContext = await this.authContextProvider.getAuthContext();
    return authContext?.tenant.businessId ?? null;
  }

  /**
   * Stores each account's holdings for the day of its scrape, keeping the day's latest scrape, and
   * removes the holdings a newer scrape of the same day no longer lists. Every account item is the
   * account's full list, so an empty one clears the day. Earlier days are never touched.
   */
  async uploadPoalimSecurityBalances(
    accounts: readonly PoalimSecurityBalancesAccountInput[],
  ): Promise<PoalimSecurityBalancesUploadResult> {
    const result = { inserted: 0, updated: 0, unchanged: 0, deleted: 0 };
    if (accounts.length === 0) {
      return result;
    }

    const businessId = await this.getBusinessId();
    if (!businessId) {
      // owner_id is NOT NULL and drives the table's RLS WITH CHECK clause: without a
      // tenant context the insert would fail deep inside Postgres with an opaque error.
      throw new GraphQLError(
        'Cannot upload Poalim security balances: no business context found in the auth context',
        { extensions: { code: 'FORBIDDEN' } },
      );
    }

    // Validated before the transaction opens, so a bad item refuses the whole upload up front.
    const prepared = accounts.map(account =>
      preparePoalimSecurityBalancesAccount(account, businessId),
    );

    await this.db.transaction(async client => {
      for (const account of prepared) {
        const counts = await this.storeAccount(account, businessId, client);
        result.inserted += counts.inserted;
        result.updated += counts.updated;
        result.unchanged += counts.unchanged;
        result.deleted += counts.deleted;
      }
    });

    return result;
  }

  private async storeAccount(
    account: PreparedPoalimSecurityBalancesAccount,
    ownerId: string,
    client: PoolClient,
  ): Promise<PoalimSecurityBalancesUploadResult> {
    let inserted = 0;
    let updated = 0;
    for (let i = 0; i < account.rows.length; i += UPSERT_CHUNK_SIZE) {
      const returned = await upsertPoalimSecurityBalances.run(
        { balances: account.rows.slice(i, i + UPSERT_CHUNK_SIZE) },
        client,
      );
      for (const row of returned) {
        if (row.inserted) {
          inserted += 1;
        } else {
          updated += 1;
        }
      }
    }

    // After the upsert, every listed holding carries this scrape or a newer one, so the
    // scraped_at guard alone already spares them; the key list states the intent.
    const deleted = await deleteUnlistedPoalimSecurityBalances.run(
      {
        ownerId,
        bankNumber: account.bankNumber,
        branchNumber: account.branchNumber,
        accountNumber: account.accountNumber,
        asOfDate: account.asOfDate,
        scrapedAt: account.scrapedAt,
        securityKeys: account.securityKeys,
      },
      client,
    );

    return {
      inserted,
      updated,
      unchanged: account.rows.length - inserted - updated,
      deleted: deleted.length,
    };
  }
}
