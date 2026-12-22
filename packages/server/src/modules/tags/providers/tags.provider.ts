import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { findByKeys } from '../../../shared/helpers/batch-results.js';
import { reassureOwnerIdExists } from '../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import type {
  IAddNewTagParams,
  IAddNewTagQuery,
  IDeleteTagParams,
  IDeleteTagQuery,
  IGetAllTagsQuery,
  IGetAllTagsResult,
  IGetTagsByIDsQuery,
  IGetTagsByNamesQuery,
  IRenameTagParams,
  IRenameTagQuery,
  IUpdateTagParentParams,
  IUpdateTagParentQuery,
} from '../types.js';

const getAllTags = sql<IGetAllTagsQuery>`
  SELECT id AS "id!", parent, name AS "name!", names_path, ids_path, owner_id AS "owner_id!"
  FROM accounter_schema.extended_tags;
`;

const getTagsByIDs = sql<IGetTagsByIDsQuery>`
  SELECT id AS "id!", parent, name AS "name!", names_path, ids_path, owner_id AS "owner_id!"
  FROM accounter_schema.extended_tags
  WHERE id in $$tagIDs;`;

const getTagsByNames = sql<IGetTagsByNamesQuery>`
  SELECT id AS "id!", parent, name AS "name!", names_path, ids_path, owner_id AS "owner_id!"
  FROM accounter_schema.extended_tags
  WHERE name in $$tagNames;`;

const addNewTag = sql<IAddNewTagQuery>`
  INSERT INTO accounter_schema.tags (name, parent, owner_id)
  VALUES ($name, $parentId, $ownerId)
  RETURNING *;
`;

const renameTag = sql<IRenameTagQuery>`
  UPDATE accounter_schema.tags
  SET name = $newName
  WHERE id = $id
  RETURNING *;
`;

const deleteTag = sql<IDeleteTagQuery>`
  DELETE FROM accounter_schema.tags
  WHERE id = $id
  RETURNING *;
`;

const updateTagParent = sql<IUpdateTagParentQuery>`
  UPDATE accounter_schema.tags
  SET parent = $parentId
  WHERE id = $id
  RETURNING *;
`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class TagsProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
  ) {}

  private allTagsCache: Promise<IGetAllTagsResult[]> | null = null;
  public getAllTags() {
    if (this.allTagsCache) {
      return this.allTagsCache;
    }
    this.allTagsCache = getAllTags.run(undefined, this.db).then(tags => {
      // Prime the DataLoaders with the fetched tags
      tags.map(tag => {
        if (tag?.id) {
          this.getTagByIDLoader.prime(tag.id, tag);
        }
        if (tag?.name) {
          this.getTagByNameLoader.prime(tag.name, tag);
        }
      });
      return tags;
    });
    return this.allTagsCache;
  }

  private async batchTagsByID(tagIDs: readonly string[]) {
    const tags = await getTagsByIDs.run({ tagIDs }, this.db);
    return findByKeys(tagIDs, tags, tag => tag.id);
  }

  public getTagByIDLoader = new DataLoader((keys: readonly string[]) => this.batchTagsByID(keys));

  private async batchTagsByNames(tagNames: readonly string[]) {
    const tags = await getTagsByNames.run({ tagNames }, this.db);
    return findByKeys(tagNames, tags, tag => tag.name);
  }

  public getTagByNameLoader = new DataLoader((keys: readonly string[]) =>
    this.batchTagsByNames(keys),
  );

  public async addNewTag(params: IAddNewTagParams) {
    // TODO(multi-business): accept an explicit target business once the addTag
    // mutation exposes one; today a tag is created for the request's primary business.
    const { ownerId } = await this.adminContextProvider.getVerifiedAdminContext();
    const result = await addNewTag.run(reassureOwnerIdExists(params, ownerId), this.db);
    this.clearCache();
    return result;
  }

  public async renameTag(params: IRenameTagParams) {
    const result = await renameTag.run(params, this.db);
    this.clearCache();
    return result;
  }

  public async deleteTag(params: IDeleteTagParams) {
    const result = await deleteTag.run(params, this.db);
    this.clearCache();
    return result;
  }

  public async updateTagParent(params: IUpdateTagParentParams) {
    const result = await updateTagParent.run(params, this.db);
    this.clearCache();
    return result;
  }

  public clearCache() {
    this.allTagsCache = null;
    this.getTagByIDLoader.clearAll();
    this.getTagByNameLoader.clearAll();
  }
}
