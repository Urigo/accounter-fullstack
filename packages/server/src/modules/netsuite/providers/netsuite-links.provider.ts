import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports -- type-only, for the transaction client
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IDeleteNetSuiteLinkQuery,
  IDeleteTravelRecordOfTravellerParams,
  IDeleteTravelRecordOfTravellerQuery,
  IGetNetSuiteLinksByIdsQuery,
  IGetNetSuiteLinksOfMovedCostsParams,
  IGetNetSuiteLinksOfMovedCostsQuery,
  IGetNetSuiteLinksQuery,
  IGetNetSuiteLinksResult,
  ILockNetSuiteAccountQuery,
  IUpsertNetSuiteLinkQuery,
} from '../types.js';

const getNetSuiteLinks = sql<IGetNetSuiteLinksQuery>`
  SELECT *
  FROM accounter_schema.netsuite_links
  WHERE owner_id = $ownerId!
    AND netsuite_account_id = $netsuiteAccountId!
    AND record_type IN $$recordTypes!;`;

const getNetSuiteLinksByIds = sql<IGetNetSuiteLinksByIdsQuery>`
  SELECT *
  FROM accounter_schema.netsuite_links
  WHERE owner_id = $ownerId!
    AND netsuite_account_id = $netsuiteAccountId!
    AND record_type = $recordType!
    AND netsuite_id = ANY ($netsuiteIds!::TEXT[]);`;

const getNetSuiteLinksOfMovedCosts = sql<IGetNetSuiteLinksOfMovedCostsQuery>`
  SELECT *
  FROM accounter_schema.netsuite_links
  WHERE owner_id = $ownerId!
    AND netsuite_account_id = $netsuiteAccountId!
    AND record_type = 'cost_line'
    AND starts_with(netsuite_id, $movedKey! || ':');`;

const upsertNetSuiteLink = sql<IUpsertNetSuiteLinkQuery>`
  INSERT INTO accounter_schema.netsuite_links (
    owner_id,
    netsuite_account_id,
    record_type,
    netsuite_id,
    business_id,
    business_trip_id,
    trip_expense_id
  )
  VALUES (
    $ownerId!,
    $netsuiteAccountId!,
    $recordType!,
    $netsuiteId!,
    $businessId,
    $businessTripId,
    $tripExpenseId
  )
  ON CONFLICT (owner_id, netsuite_account_id, record_type, netsuite_id) DO UPDATE
  SET
    business_id = EXCLUDED.business_id,
    business_trip_id = EXCLUDED.business_trip_id,
    trip_expense_id = EXCLUDED.trip_expense_id
  RETURNING *;`;

const deleteNetSuiteLink = sql<IDeleteNetSuiteLinkQuery>`
  DELETE FROM accounter_schema.netsuite_links
  WHERE owner_id = $ownerId!
    AND netsuite_account_id = $netsuiteAccountId!
    AND record_type = $recordType!
    AND netsuite_id = $netsuiteId!
  RETURNING id;`;

const deleteTravelRecordOfTraveller = sql<IDeleteTravelRecordOfTravellerQuery>`
  DELETE FROM accounter_schema.netsuite_links
  WHERE owner_id = $ownerId!
    AND netsuite_account_id = $netsuiteAccountId!
    AND record_type = 'travel_record'
    AND business_trip_id = $businessTripId!
    AND business_id = $businessId!
  RETURNING id;`;

// Two imports at once would otherwise both find a line that is not here yet, and book it twice.
const lockNetSuiteAccount = sql<ILockNetSuiteAccountQuery>`
  SELECT pg_advisory_xact_lock(
    hashtextextended(format('netsuite-import:%s', $ownerId!::UUID), 0)
  ) AS locked;`;

export type NetSuiteLinkType = 'employee' | 'travel_record' | 'expense_line' | 'cost_line';

export type NetSuiteLink = IGetNetSuiteLinksResult;

type NetSuiteLinkKey = {
  ownerId: string;
  netsuiteAccountId: string;
  recordType: NetSuiteLinkType;
  netsuiteId: string;
};

/** Which NetSuite record is which record in Accounter (`netsuite_links`) */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class NetSuiteLinksProvider {
  constructor(private db: TenantAwareDBClient) {}

  /** Every link of the given types for one NetSuite account */
  public getLinks(
    ownerId: string,
    netsuiteAccountId: string,
    recordTypes: NetSuiteLinkType[],
    client?: PoolClient,
  ): Promise<NetSuiteLink[]> {
    return getNetSuiteLinks.run({ ownerId, netsuiteAccountId, recordTypes }, client ?? this.db);
  }

  /** The links of these NetSuite records, by NetSuite id; those that have none are left out */
  public async getLinksByIds(
    params: Omit<NetSuiteLinkKey, 'netsuiteId'> & { netsuiteIds: string[] },
    client?: PoolClient,
  ): Promise<Map<string, NetSuiteLink>> {
    const rows = await getNetSuiteLinksByIds.run(params, client ?? this.db);
    return new Map(rows.map(row => [row.netsuite_id, row]));
  }

  /** The links of all costs that one entry moved, see `movedCostsKey` */
  public getLinksOfMovedCosts(
    params: IGetNetSuiteLinksOfMovedCostsParams,
    client: PoolClient,
  ): Promise<NetSuiteLink[]> {
    return getNetSuiteLinksOfMovedCosts.run(params, client);
  }

  /** Holds back anyone else who brings NetSuite records into this business, until the scope ends */
  public async lockAccount(ownerId: string, client: PoolClient): Promise<void> {
    await lockNetSuiteAccount.run({ ownerId }, client);
  }

  /** Links a NetSuite record to its record here, in place of the link it had */
  public async setLink(
    link: NetSuiteLinkKey & {
      businessId?: string | null;
      businessTripId?: string | null;
      tripExpenseId?: string | null;
    },
    client?: PoolClient,
  ): Promise<NetSuiteLink> {
    const [stored] = await upsertNetSuiteLink.run(link, client ?? this.db);
    if (!stored) {
      throw new Error(`Failed to link NetSuite ${link.recordType} ${link.netsuiteId}`);
    }
    return stored;
  }

  public async deleteLink(key: NetSuiteLinkKey, client?: PoolClient): Promise<boolean> {
    return (await deleteNetSuiteLink.run(key, client ?? this.db)).length > 0;
  }

  /** Lets go of the Travel Record of a traveller's trip, to link another one in its place */
  public async deleteLinkOfTraveller(
    params: IDeleteTravelRecordOfTravellerParams,
    client?: PoolClient,
  ): Promise<void> {
    await deleteTravelRecordOfTraveller.run(params, client ?? this.db);
  }
}
