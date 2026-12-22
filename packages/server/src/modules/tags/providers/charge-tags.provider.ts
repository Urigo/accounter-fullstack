import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
// oxlint-disable-next-line no-restricted-imports
import type { PoolClient } from 'pg';
import { sql, type IDatabaseConnection } from '@pgtyped/runtime';
import { findByKeys } from '../../../shared/helpers/batch-results.js';
import { reassureOwnerIdExists } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IClearAllChargeTagsQuery,
  IClearChargeTagsParams,
  IClearChargeTagsQuery,
  IGetTagIdsByChargeIDsQuery,
  IGetTagsByIDsResult,
  IInsertChargeTagParams,
  IInsertChargeTagQuery,
  IUpdateChargeTagPartParams,
  IUpdateChargeTagPartQuery,
} from '../types.js';
import { TagsProvider } from './tags.provider.js';

const getTagIdsByChargeIDs = sql<IGetTagIdsByChargeIDsQuery>`
    SELECT *
    FROM accounter_schema.charge_tags
    WHERE charge_id IN $$chargeIDs;`;

const clearChargeTags = sql<IClearChargeTagsQuery>`
    DELETE FROM accounter_schema.charge_tags
    WHERE charge_id = $chargeId
    AND tag_id IN $$tagIDs;`;

const clearAllChargeTags = sql<IClearAllChargeTagsQuery>`
    DELETE FROM accounter_schema.charge_tags
    WHERE charge_id IN $$chargeIds;`;

const insertChargeTag = sql<IInsertChargeTagQuery>`
    INSERT INTO accounter_schema.charge_tags (charge_id, tag_id, part, owner_id) VALUES ($chargeId, $tagId, $part, $ownerId) ON CONFLICT DO NOTHING;`;

const updateChargeTagPart = sql<IUpdateChargeTagPartQuery>`
    UPDATE accounter_schema.charge_tags
    SET
    part = COALESCE(
      $part,
      part
    )
    WHERE charge_id = $chargeId
      AND tag_id = $tagId;`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class ChargeTagsProvider {
  constructor(
    private db: TenantAwareDBClient,
    private tagsProvider: TagsProvider,
    private adminContextProvider: AdminContextProvider,
  ) {}

  private async batchTagsByChargeID(chargeIDs: readonly string[]) {
    const tagsMatches = await getTagIdsByChargeIDs.run({ chargeIDs }, this.db);
    const tags = await this.tagsProvider.getTagByIDLoader
      .loadMany(tagsMatches.map(tag => tag.tag_id))
      .then(tags => tags.filter(tag => tag && !(tag instanceof Error)) as IGetTagsByIDsResult[]);
    const tagsByChargeId = new Map<string, IGetTagsByIDsResult[]>();
    const matchedTags = findByKeys(
      tagsMatches.map(match => match.tag_id),
      tags,
      tag => tag.id,
    );
    tagsMatches.map((match, index) => {
      const tag = matchedTags[index];
      if (!tag) return;
      if (tagsByChargeId.has(match.charge_id)) {
        tagsByChargeId.get(match.charge_id)!.push(tag);
      } else {
        tagsByChargeId.set(match.charge_id, [tag]);
      }
    });
    return chargeIDs.map(id => tagsByChargeId.get(id) ?? []);
  }

  public getTagsByChargeIDLoader = new DataLoader((chargeIds: readonly string[]) =>
    this.batchTagsByChargeID(chargeIds),
  );

  public async clearChargeTags(params: IClearChargeTagsParams) {
    const result = await clearChargeTags.run(params, this.db);
    if (params.chargeId) {
      this.invalidateTagsByChargeID(params.chargeId);
    }
    return result;
  }

  /** Removes every tag of the given charges. */
  public async clearAllChargeTags(chargeIds: readonly string[], client?: PoolClient) {
    if (chargeIds.length === 0) {
      return;
    }
    await clearAllChargeTags.run({ chargeIds }, client ?? this.db);
    chargeIds.map(chargeId => this.invalidateTagsByChargeID(chargeId));
  }

  public async insertChargeTag(params: IInsertChargeTagParams, dbConnection?: IDatabaseConnection) {
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const result = await insertChargeTag.run(
      reassureOwnerIdExists(params, ownerId),
      dbConnection ?? this.db,
    );
    if (params.chargeId) {
      this.invalidateTagsByChargeID(params.chargeId);
    }
    return result;
  }

  public async updateChargeTagPart(params: IUpdateChargeTagPartParams) {
    const result = await updateChargeTagPart.run(params, this.db);
    if (params.chargeId) {
      this.invalidateTagsByChargeID(params.chargeId);
    }
    return result;
  }

  public async invalidateTagsByChargeID(chargeId: string) {
    this.getTagsByChargeIDLoader.clear(chargeId);
  }

  public clearCache() {
    this.getTagsByChargeIDLoader.clearAll();
  }
}
