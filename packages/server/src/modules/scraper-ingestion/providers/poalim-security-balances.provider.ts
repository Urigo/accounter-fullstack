import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import type {
  IAdvancePoalimSecurityBalanceScrapeQuery,
  IClaimPoalimSecurityBalanceScrapeQuery,
  ILockPoalimSecurityBalanceScrapeQuery,
  IUpsertPoalimSecurityBalancesParams,
  IUpsertPoalimSecurityBalancesQuery,
  IZeroUnlistedPoalimSecurityBalancesQuery,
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
 * older or repeated upload leaves the stored day as it is. `xmax` is 0 only on a row version this
 * statement inserted (an updated version carries the updating transaction's id), so `inserted`
 * tells new rows from replaced ones; a row the WHERE kept is not returned at all.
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
    ownerId!,
    bankNumber!,
    branchNumber!,
    accountNumber!,
    securityKey!,
    asOfDate!,
    scrapedAt!,
    units!,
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
    listed = TRUE,
    updated_at = now()
  WHERE EXCLUDED.scraped_at > poalim_security_balances.scraped_at
  RETURNING id, (xmax = 0) AS "inserted!";
`;

/**
 * Records the first scrape of an account and day. The inserted row stays locked until commit, so a
 * concurrent upload of the same account and day waits here and then finds it. Returns nothing when
 * the account and day were scraped before.
 */
const claimPoalimSecurityBalanceScrape = sql<IClaimPoalimSecurityBalanceScrapeQuery>`
  INSERT INTO accounter_schema.poalim_security_balance_scrapes (
    owner_id,
    bank_number,
    branch_number,
    account_number,
    as_of_date,
    scraped_at
  )
  VALUES ($ownerId!, $bankNumber!, $branchNumber!, $accountNumber!, $asOfDate!, $scrapedAt!)
  ON CONFLICT ON CONSTRAINT poalim_security_balance_scrapes_natural_key DO NOTHING
  RETURNING id;
`;

/** The latest recorded scrape of an account and day, locked until commit. */
const lockPoalimSecurityBalanceScrape = sql<ILockPoalimSecurityBalanceScrapeQuery>`
  SELECT id, scraped_at
  FROM accounter_schema.poalim_security_balance_scrapes
  WHERE owner_id = $ownerId!
    AND bank_number = $bankNumber!
    AND branch_number = $branchNumber!
    AND account_number = $accountNumber!
    AND as_of_date = $asOfDate!
  FOR UPDATE;
`;

const advancePoalimSecurityBalanceScrape = sql<IAdvancePoalimSecurityBalanceScrapeQuery>`
  UPDATE accounter_schema.poalim_security_balance_scrapes
  SET scraped_at = $scrapedAt!, updated_at = now()
  WHERE id = $id!
  RETURNING id;
`;

/**
 * Marks the holdings of one account and day that a newer scrape no longer lists as unlisted: sold
 * during the day. The row stays, with zero current units and value, and keeps its morning units:
 * the holding was there at the start of the day, and the day's morning total, which is compared
 * with the executions before the day, would otherwise lose it. A holding is a key and a
 * sub-account; a missing sub-account travels as an empty string. A holding already unlisted
 * only has its `scraped_at` moved, so that it stays the latest scrape that reported the holding;
 * `was_listed` (the row before this update, a Postgres 18 RETURNING OLD) tells which rows this
 * scrape unlisted.
 */
const zeroUnlistedPoalimSecurityBalances = sql<IZeroUnlistedPoalimSecurityBalancesQuery>`
  UPDATE accounter_schema.poalim_security_balances b
  SET
    units = 0,
    value = 0,
    value_ils = 0,
    average_price_value = 0,
    listed = FALSE,
    scraped_at = $scrapedAt!,
    updated_at = now()
  WHERE b.owner_id = $ownerId!
    AND b.bank_number = $bankNumber!
    AND b.branch_number = $branchNumber!
    AND b.account_number = $accountNumber!
    AND b.as_of_date = $asOfDate!
    AND b.scraped_at < $scrapedAt!
    AND NOT EXISTS (
      SELECT 1
      FROM unnest($securityKeys!::TEXT[], $subAccounts!::TEXT[]) AS reported (security_key, sub_account)
      WHERE reported.security_key = b.security_key
        AND reported.sub_account = COALESCE(b.sub_account, '')
    )
  RETURNING b.id, old.listed AS was_listed;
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
  /** The holdings the account lists, the same order as `rows`; no sub-account is '' */
  securityKeys: string[];
  subAccounts: string[];
  rows: BalanceRow[];
};

/**
 * How far in the future a scrape may claim to be. A scrape stamped further ahead (a wrong clock)
 * would record a day that has not come yet, and every correct scrape after it would be skipped as
 * older; a little leeway allows for clock drift between the scraper and the server.
 */
export const MAX_SCRAPED_AT_LEAD_MS = 60 * 60 * 1000;

function refuse(message: string): never {
  throw new GraphQLError(`Cannot upload Poalim security balances: ${message}`, {
    extensions: { code: 'BAD_USER_INPUT' },
  });
}

/**
 * Turns one account item into the rows it stores. The day is the calendar day of the scrape in
 * the tenant timezone constant (`TENANT_TIMEZONE`). A holding is a security key and a sub-account,
 * both trimmed; a blank sub-account counts as none, and a blank key is refused. A holding repeated
 * verbatim is stored once; a holding listed twice with different figures is refused, since the
 * list cannot say which one is true. A scrape stamped more than an hour ahead of `now` is refused.
 */
export function preparePoalimSecurityBalancesAccount(
  account: PoalimSecurityBalancesAccountInput,
  ownerId: string,
  now: Date = new Date(),
): PreparedPoalimSecurityBalancesAccount {
  const { bankNumber, branchNumber, accountNumber, scrapedAt } = account;
  const accountLabel = `account ${branchNumber}-${accountNumber}`;
  if (!(scrapedAt instanceof Date) || Number.isNaN(scrapedAt.getTime())) {
    refuse(`${accountLabel} has an invalid scrapedAt`);
  }
  if (scrapedAt.getTime() - now.getTime() > MAX_SCRAPED_AT_LEAD_MS) {
    refuse(
      `${accountLabel} has a scrapedAt in the future (${scrapedAt.toISOString()}); check the scraper's clock`,
    );
  }
  const asOfDate = instantToTimelessDate(scrapedAt);

  const byHolding = new Map<string, { row: BalanceRow; signature: string }>();
  for (const balance of account.balances) {
    const securityKey = balance.securityKey.trim();
    if (!securityKey) {
      refuse(`${accountLabel} lists a holding with a blank security key`);
    }
    const subAccount = balance.subAccount?.trim() || null;
    const row: BalanceRow = {
      ownerId,
      bankNumber,
      branchNumber,
      accountNumber,
      securityKey,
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
      subAccount,
      delayInMin: balance.delayInMin ?? null,
    };
    const holding = JSON.stringify([securityKey, subAccount]);
    const signature = JSON.stringify(row);
    const existing = byHolding.get(holding);
    if (!existing) {
      byHolding.set(holding, { row, signature });
    } else if (existing.signature !== signature) {
      refuse(
        `${accountLabel} lists security key ${securityKey}${subAccount ? ` in sub-account ${subAccount}` : ''} twice with different figures`,
      );
    }
  }

  const rows = [...byHolding.values()].map(({ row }) => row);
  return {
    bankNumber,
    branchNumber,
    accountNumber,
    scrapedAt,
    asOfDate,
    securityKeys: rows.map(row => row.securityKey as string),
    subAccounts: rows.map(row => row.subAccount ?? ''),
    rows,
  };
}

/**
 * The order accounts are locked in. Every upload takes its account-day locks in this order, so
 * two uploads that share accounts never wait on each other in a cycle.
 */
function compareLockOrder(
  a: PreparedPoalimSecurityBalancesAccount,
  b: PreparedPoalimSecurityBalancesAccount,
): number {
  return (
    a.bankNumber - b.bankNumber ||
    a.branchNumber - b.branchNumber ||
    a.accountNumber - b.accountNumber ||
    a.asOfDate.localeCompare(b.asOfDate) ||
    a.scrapedAt.getTime() - b.scrapedAt.getTime()
  );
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
   * empties the holdings a newer scrape of the same day no longer lists (zero current units, the
   * morning units kept). Every account item is the account's full list, so an empty one empties
   * the day. Earlier days are never touched.
   */
  async uploadPoalimSecurityBalances(
    accounts: readonly PoalimSecurityBalancesAccountInput[],
  ): Promise<PoalimSecurityBalancesUploadResult> {
    const result = { inserted: 0, updated: 0, unchanged: 0, zeroed: 0 };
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
    const prepared = accounts
      .map(account => preparePoalimSecurityBalancesAccount(account, businessId))
      .sort(compareLockOrder);

    await this.db.transaction(async client => {
      for (const account of prepared) {
        const counts = await this.storeAccount(account, businessId, client);
        result.inserted += counts.inserted;
        result.updated += counts.updated;
        result.unchanged += counts.unchanged;
        result.zeroed += counts.zeroed;
      }
    });

    return result;
  }

  /**
   * Stores one account item, unless the account and day already have this scrape or a newer one:
   * then the whole item is stale, and applying any of it could bring back a holding the newer
   * scrape emptied. The account-day's scrape row is locked first, so a concurrent upload of the
   * same account and day waits for this one to commit.
   */
  private async storeAccount(
    account: PreparedPoalimSecurityBalancesAccount,
    ownerId: string,
    client: PoolClient,
  ): Promise<PoalimSecurityBalancesUploadResult> {
    const accountDay = {
      ownerId,
      bankNumber: account.bankNumber,
      branchNumber: account.branchNumber,
      accountNumber: account.accountNumber,
      asOfDate: account.asOfDate,
    };

    const claimed = await claimPoalimSecurityBalanceScrape.run(
      { ...accountDay, scrapedAt: account.scrapedAt },
      client,
    );
    let scrapeToAdvance: string | null = null;
    if (claimed.length === 0) {
      const [recorded] = await lockPoalimSecurityBalanceScrape.run(accountDay, client);
      if (!recorded) {
        throw new GraphQLError(
          `Cannot upload Poalim security balances: the scrape record of account ${account.branchNumber}-${account.accountNumber} on ${account.asOfDate} cannot be read`,
        );
      }
      if (recorded.scraped_at.getTime() >= account.scrapedAt.getTime()) {
        return { inserted: 0, updated: 0, unchanged: account.rows.length, zeroed: 0 };
      }
      scrapeToAdvance = recorded.id;
    }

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

    const unlistedRows = await zeroUnlistedPoalimSecurityBalances.run(
      {
        ...accountDay,
        scrapedAt: account.scrapedAt,
        securityKeys: account.securityKeys,
        subAccounts: account.subAccounts,
      },
      client,
    );

    if (scrapeToAdvance) {
      await advancePoalimSecurityBalanceScrape.run(
        { id: scrapeToAdvance, scrapedAt: account.scrapedAt },
        client,
      );
    }

    return {
      inserted,
      updated,
      unchanged: account.rows.length - inserted - updated,
      zeroed: unlistedRows.filter(row => row.was_listed).length,
    };
  }
}
