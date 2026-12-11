import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import type { IGetChargeIdsByScrapedRowIdsQuery } from '../__generated__/scraped-row-charges.types.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';

/**
 * The charge each scraped row ended up in, by the row's id in its source table.
 *
 * A bank or card row reaches a charge through `transactions_raw_list` (one column per source
 * table) and the transaction created for it. A Poalim securities execution has no transaction of
 * its own: it is linked to its charge in `charges_securities_executions`. A row that is in neither
 * (a SWIFT message, a security's reference data, a row whose charge is not created yet) has none.
 *
 * Every source column of `transactions_raw_list` is listed: each has a unique index, so the
 * lookup stays an index scan. A source table added there has to be added here as well.
 */
const getChargeIdsByScrapedRowIds = sql<IGetChargeIdsByScrapedRowIdsQuery>`
  SELECT
    COALESCE(
      rl.creditcard_id,
      rl.poalim_ils_id,
      rl.poalim_foreign_id,
      rl.poalim_swift_id,
      rl.amex_id,
      rl.cal_id,
      rl.max_creditcard_id,
      rl.bank_discount_id,
      rl.etherscan_id,
      rl.otsar_hahayal_ils_id,
      rl.otsar_hahayal_foreign_id,
      rl.otsar_hahayal_creditcard_id,
      rl.leumi_ils_id,
      rl.leumi_foreign_id,
      rl.leumi_creditcard_id,
      rl.payoneer_id
    ) AS "row_id!",
    t.charge_id AS "charge_id!"
  FROM accounter_schema.transactions_raw_list rl
  JOIN accounter_schema.transactions t ON t.source_id = rl.id
  WHERE rl.creditcard_id = ANY($rowIds!::UUID[])
    OR rl.poalim_ils_id = ANY($rowIds!::UUID[])
    OR rl.poalim_foreign_id = ANY($rowIds!::UUID[])
    OR rl.poalim_swift_id = ANY($rowIds!::UUID[])
    OR rl.amex_id = ANY($rowIds!::UUID[])
    OR rl.cal_id = ANY($rowIds!::UUID[])
    OR rl.max_creditcard_id = ANY($rowIds!::UUID[])
    OR rl.bank_discount_id = ANY($rowIds!::UUID[])
    OR rl.etherscan_id = ANY($rowIds!::UUID[])
    OR rl.otsar_hahayal_ils_id = ANY($rowIds!::UUID[])
    OR rl.otsar_hahayal_foreign_id = ANY($rowIds!::UUID[])
    OR rl.otsar_hahayal_creditcard_id = ANY($rowIds!::UUID[])
    OR rl.leumi_ils_id = ANY($rowIds!::UUID[])
    OR rl.leumi_foreign_id = ANY($rowIds!::UUID[])
    OR rl.leumi_creditcard_id = ANY($rowIds!::UUID[])
    OR rl.payoneer_id = ANY($rowIds!::UUID[])
  UNION ALL
  SELECT l.execution_id, l.charge_id
  FROM accounter_schema.charges_securities_executions l
  WHERE l.execution_id = ANY($rowIds!::UUID[])
    AND l.charge_id IS NOT NULL;`;

const UUID_PATTERN = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class ScrapedRowChargesProvider {
  constructor(private db: TenantAwareDBClient) {}

  private async batchChargeIdsByRowIds(rowIds: readonly string[]): Promise<(string | null)[]> {
    // Some sources (Kraken, Etana) use text ids; they never reach this lookup as a UUID.
    const uuids = [
      ...new Set(rowIds.filter(id => UUID_PATTERN.test(id)).map(id => id.toLowerCase())),
    ];
    const chargeByRow = new Map<string, string>();
    if (uuids.length > 0) {
      const rows = await getChargeIdsByScrapedRowIds.run({ rowIds: uuids }, this.db);
      for (const row of rows) {
        // A row that somehow maps to two charges keeps the first one found.
        if (!chargeByRow.has(row.row_id)) chargeByRow.set(row.row_id, row.charge_id);
      }
    }
    return rowIds.map(id => chargeByRow.get(id.toLowerCase()) ?? null);
  }

  /** The charge a scraped row belongs to, or null when it has none yet. */
  public getChargeIdByScrapedRowIdLoader = new DataLoader((rowIds: readonly string[]) =>
    this.batchChargeIdsByRowIds(rowIds),
  );
}
