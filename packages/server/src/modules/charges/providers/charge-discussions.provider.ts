import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// eslint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IDeleteDiscussionsByChargeIdQuery,
  IGetDiscussionIdsByChargeIdsQuery,
  IReplaceDiscussionsChargeIdParams,
  IReplaceDiscussionsChargeIdQuery,
} from '../types.js';

const getDiscussionIdsByChargeIds = sql<IGetDiscussionIdsByChargeIdsQuery>`
  SELECT id, charge_id
  FROM accounter_schema.discussions
  WHERE charge_id IN $$chargeIds;`;

const replaceDiscussionsChargeId = sql<IReplaceDiscussionsChargeIdQuery>`
  UPDATE accounter_schema.discussions
  SET charge_id = $assertChargeID
  WHERE charge_id = $replaceChargeID
  RETURNING id;`;

const deleteDiscussionsByChargeId = sql<IDeleteDiscussionsByChargeIdQuery>`
  DELETE FROM accounter_schema.discussions
  WHERE charge_id = $chargeId
  RETURNING id;`;

/**
 * The discussions a charge has of its own (`discussions.charge_id`), for the paths that move or
 * delete charges (`docs/charge-discussions/design.md` §6). Discussions on a charge's documents
 * and transactions are not among them: they follow their item.
 *
 * Writes take the caller's transaction `client`, so they commit or roll back with the move or the
 * delete they belong to.
 */
@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class ChargeDiscussionsProvider {
  constructor(private db: TenantAwareDBClient) {}

  private async batchDiscussionIdsByChargeIds(chargeIds: readonly string[]) {
    const rows = await getDiscussionIdsByChargeIds.run({ chargeIds }, this.db);
    return chargeIds.map(chargeId =>
      rows.filter(row => row.charge_id === chargeId).map(row => ({ id: row.id })),
    );
  }

  /** The ids of a charge's own discussions, by charge id: what `isChargeEmpty` counts */
  public discussionIdsByChargeIdLoader = new DataLoader((chargeIds: readonly string[]) =>
    this.batchDiscussionIdsByChargeIds(chargeIds),
  );

  /**
   * Re-points the own discussions of charge `replaceChargeID` to charge `assertChargeID` (a merge).
   * Returns how many moved.
   */
  public async replaceDiscussionsChargeId(
    params: IReplaceDiscussionsChargeIdParams,
    client?: PoolClient,
  ): Promise<number> {
    const moved = await replaceDiscussionsChargeId.run(params, client ?? this.db);
    for (const chargeId of [params.replaceChargeID, params.assertChargeID]) {
      if (chargeId) {
        this.discussionIdsByChargeIdLoader.clear(chargeId);
      }
    }
    return moved.length;
  }

  /**
   * Deletes a charge's own discussions, and with them their messages (ON DELETE CASCADE).
   * Returns how many discussions were deleted.
   */
  public async deleteChargeDiscussions(chargeId: string, client?: PoolClient): Promise<number> {
    const deleted = await deleteDiscussionsByChargeId.run({ chargeId }, client ?? this.db);
    this.discussionIdsByChargeIdLoader.clear(chargeId);
    return deleted.length;
  }
}
