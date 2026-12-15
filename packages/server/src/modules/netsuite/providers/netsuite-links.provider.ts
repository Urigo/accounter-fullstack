import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IGetNetSuiteLinksQuery,
  IGetNetSuiteLinksResult,
  IInsertNetSuiteLinkParams,
  IInsertNetSuiteLinkQuery,
} from '../types.js';

const getNetSuiteLinks = sql<IGetNetSuiteLinksQuery>`
  SELECT *
  FROM accounter_schema.netsuite_links
  WHERE owner_id = $ownerId
    AND netsuite_account_id = $netsuiteAccountId;`;

const insertNetSuiteLink = sql<IInsertNetSuiteLinkQuery>`
  INSERT INTO accounter_schema.netsuite_links (
    owner_id,
    netsuite_account_id,
    record_type,
    netsuite_id,
    business_id,
    business_trip_id,
    trip_expense_category,
    charge_id
  )
  VALUES (
    $ownerId,
    $netsuiteAccountId,
    $recordType,
    $netsuiteId,
    $businessId,
    $businessTripId,
    $tripExpenseCategory,
    $chargeId
  )
  RETURNING *;`;

export type NetSuiteLink = IGetNetSuiteLinksResult;

/** What synced NetSuite records became in Accounter (`netsuite_links`) */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class NetSuiteLinksProvider {
  constructor(private db: TenantAwareDBClient) {}

  /** Every link of one NetSuite account; a few rows per employee, category, trip and line */
  public getLinks(ownerId: string, netsuiteAccountId: string): Promise<NetSuiteLink[]> {
    return getNetSuiteLinks.run({ ownerId, netsuiteAccountId }, this.db);
  }

  public async insertLink(params: IInsertNetSuiteLinkParams): Promise<NetSuiteLink> {
    const [link] = await insertNetSuiteLink.run(params, this.db);
    if (!link) {
      throw new Error(`Failed to record NetSuite ${params.recordType} ${params.netsuiteId}`);
    }
    return link;
  }
}
