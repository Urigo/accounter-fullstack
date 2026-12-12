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
 * Every source column of `transactions_raw_list` is listed, each in a branch of its own: one
 * condition per branch lets each use that column's index, where a single OR across all of them
 * reads the whole table. `transactions.source_id` is indexed for the join. A source table added
 * to `transactions_raw_list` has to be added here as well.
 */
const getChargeIdsByScrapedRowIds = sql<IGetChargeIdsByScrapedRowIdsQuery>`
  SELECT rl.row_id AS "row_id!", t.charge_id AS "charge_id!"
  FROM (
    SELECT id, creditcard_id AS row_id FROM accounter_schema.transactions_raw_list
    WHERE creditcard_id = ANY($rowIds!::UUID[])
    UNION ALL
    SELECT id, poalim_ils_id AS row_id FROM accounter_schema.transactions_raw_list
    WHERE poalim_ils_id = ANY($rowIds!::UUID[])
    UNION ALL
    SELECT id, poalim_foreign_id AS row_id FROM accounter_schema.transactions_raw_list
    WHERE poalim_foreign_id = ANY($rowIds!::UUID[])
    UNION ALL
    SELECT id, poalim_swift_id AS row_id FROM accounter_schema.transactions_raw_list
    WHERE poalim_swift_id = ANY($rowIds!::UUID[])
    UNION ALL
    SELECT id, amex_id AS row_id FROM accounter_schema.transactions_raw_list
    WHERE amex_id = ANY($rowIds!::UUID[])
    UNION ALL
    SELECT id, cal_id AS row_id FROM accounter_schema.transactions_raw_list
    WHERE cal_id = ANY($rowIds!::UUID[])
    UNION ALL
    SELECT id, max_creditcard_id AS row_id FROM accounter_schema.transactions_raw_list
    WHERE max_creditcard_id = ANY($rowIds!::UUID[])
    UNION ALL
    SELECT id, bank_discount_id AS row_id FROM accounter_schema.transactions_raw_list
    WHERE bank_discount_id = ANY($rowIds!::UUID[])
    UNION ALL
    SELECT id, etherscan_id AS row_id FROM accounter_schema.transactions_raw_list
    WHERE etherscan_id = ANY($rowIds!::UUID[])
    UNION ALL
    SELECT id, otsar_hahayal_ils_id AS row_id FROM accounter_schema.transactions_raw_list
    WHERE otsar_hahayal_ils_id = ANY($rowIds!::UUID[])
    UNION ALL
    SELECT id, otsar_hahayal_foreign_id AS row_id FROM accounter_schema.transactions_raw_list
    WHERE otsar_hahayal_foreign_id = ANY($rowIds!::UUID[])
    UNION ALL
    SELECT id, otsar_hahayal_creditcard_id AS row_id FROM accounter_schema.transactions_raw_list
    WHERE otsar_hahayal_creditcard_id = ANY($rowIds!::UUID[])
    UNION ALL
    SELECT id, leumi_ils_id AS row_id FROM accounter_schema.transactions_raw_list
    WHERE leumi_ils_id = ANY($rowIds!::UUID[])
    UNION ALL
    SELECT id, leumi_foreign_id AS row_id FROM accounter_schema.transactions_raw_list
    WHERE leumi_foreign_id = ANY($rowIds!::UUID[])
    UNION ALL
    SELECT id, leumi_creditcard_id AS row_id FROM accounter_schema.transactions_raw_list
    WHERE leumi_creditcard_id = ANY($rowIds!::UUID[])
    UNION ALL
    SELECT id, payoneer_id AS row_id FROM accounter_schema.transactions_raw_list
    WHERE payoneer_id = ANY($rowIds!::UUID[])
  ) rl
  JOIN accounter_schema.transactions t ON t.source_id = rl.id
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
