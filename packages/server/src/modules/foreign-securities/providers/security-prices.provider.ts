import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import type { Currency } from '../../../shared/enums.js';
import { filterByKeys } from '../../../shared/helpers/batch-results.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IDeleteSecurityPriceQuery,
  IGetSecurityPricesByBusinessIdsQuery,
  IGetSecurityPricesByOwnerAndDateQuery,
  IUpsertSecurityPriceQuery,
} from '../types.js';

/**
 * Tenant scoping is row level security, as on the other securities tables. Reads follow the
 * request's whole business scope, so the owner-and-date lookup names its owner explicitly.
 */
const getSecurityPricesByBusinessIds = sql<IGetSecurityPricesByBusinessIdsQuery>`
  SELECT *
  FROM accounter_schema.security_prices
  WHERE security_business_id IN $$businessIds
  ORDER BY date DESC;`;

const getSecurityPricesByOwnerAndDate = sql<IGetSecurityPricesByOwnerAndDateQuery>`
  SELECT *
  FROM accounter_schema.security_prices
  WHERE owner_id = $ownerId!
    AND date = $date!;`;

const upsertSecurityPrice = sql<IUpsertSecurityPriceQuery>`
  INSERT INTO accounter_schema.security_prices (owner_id, security_business_id, date, price, currency)
  VALUES ($ownerId!, $securityBusinessId!, $date!, $price!, $currency!)
  ON CONFLICT (security_business_id, date) DO UPDATE
  SET price = EXCLUDED.price,
    currency = EXCLUDED.currency
  RETURNING *;`;

const deleteSecurityPrice = sql<IDeleteSecurityPriceQuery>`
  DELETE FROM accounter_schema.security_prices
  WHERE security_business_id = $securityBusinessId!
    AND date = $date!
  RETURNING id;`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class SecurityPricesProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
  ) {}

  private async batchPricesByBusinessIds(businessIds: readonly string[]) {
    const rows = await getSecurityPricesByBusinessIds.run(
      { businessIds: [...new Set(businessIds)] },
      this.db,
    );
    return filterByKeys(businessIds, rows, row => row.security_business_id);
  }

  /** Every price entered for a security, newest first */
  public getPricesByBusinessIdLoader = new DataLoader((businessIds: readonly string[]) =>
    this.batchPricesByBusinessIds(businessIds),
  );

  /** The owner's prices on one date, by security business id */
  public async getPricesByOwnerAndDate(ownerId: string, date: TimelessDateString) {
    const rows = await getSecurityPricesByOwnerAndDate.run({ ownerId, date }, this.db);
    return new Map(rows.map(row => [row.security_business_id, row]));
  }

  /** Sets a security's price on a date, replacing the one already there */
  public async upsertPrice(params: {
    securityBusinessId: string;
    date: TimelessDateString;
    price: number;
    currency: Currency;
  }) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const [row] = await upsertSecurityPrice.run({ ...params, ownerId }, this.db);
    this.getPricesByBusinessIdLoader.clear(params.securityBusinessId);
    return row;
  }

  /**
   * Sets or removes several securities' prices on one date, all or none: a null price removes the
   * security's price on the date
   */
  public async setPrices(
    date: TimelessDateString,
    prices: readonly { securityBusinessId: string; price: number | null; currency: Currency }[],
  ): Promise<void> {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    await this.db.transaction(async client => {
      for (const { securityBusinessId, price, currency } of prices) {
        if (price == null) {
          await deleteSecurityPrice.run({ securityBusinessId, date }, client);
        } else {
          await upsertSecurityPrice.run(
            { securityBusinessId, date, price, currency, ownerId },
            client,
          );
        }
      }
    });
    for (const { securityBusinessId } of prices) {
      this.getPricesByBusinessIdLoader.clear(securityBusinessId);
    }
  }

  /** Removes a security's price on a date; whether there was one */
  public async deletePrice(securityBusinessId: string, date: TimelessDateString) {
    const rows = await deleteSecurityPrice.run({ securityBusinessId, date }, this.db);
    this.getPricesByBusinessIdLoader.clear(securityBusinessId);
    return rows.length > 0;
  }
}
