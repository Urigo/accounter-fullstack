import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type { IGetChargeFieldChangesByChargeIdsQuery } from '../types.js';

/**
 * Read side of `charge_field_changes`. The rows are written by triggers on `charges` (see the
 * `2026-12-19T10-00-00.charge-field-changes` migration), never by the server, so this provider
 * has no write method. RLS limits the rows to the request's read scope.
 */
const getChargeFieldChangesByChargeIds = sql<IGetChargeFieldChangesByChargeIdsQuery>`
  SELECT *
  FROM accounter_schema.charge_field_changes
  WHERE charge_id = ANY($chargeIds::uuid[])
  ORDER BY changed_at DESC, id DESC;`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class ChargeFieldChangesProvider {
  constructor(private db: TenantAwareDBClient) {}

  private async batchChangesByChargeIds(chargeIds: readonly string[]) {
    const rows = await getChargeFieldChangesByChargeIds.run({ chargeIds: [...chargeIds] }, this.db);
    const byChargeId = new Map<string, typeof rows>();
    for (const row of rows) {
      const list = byChargeId.get(row.charge_id);
      if (list) {
        list.push(row);
      } else {
        byChargeId.set(row.charge_id, [row]);
      }
    }
    return chargeIds.map(chargeId => byChargeId.get(chargeId) ?? []);
  }

  /** A charge's recorded field changes, newest first; empty when none were recorded. */
  public getChangesByChargeIdLoader = new DataLoader((chargeIds: readonly string[]) =>
    this.batchChangesByChargeIds(chargeIds),
  );
}
