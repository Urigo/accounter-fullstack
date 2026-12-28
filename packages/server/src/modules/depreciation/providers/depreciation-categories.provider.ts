import DataLoader from 'dataloader';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { findByKeys } from '../../../shared/helpers/batch-results.js';
import { getCacheInstance } from '../../../shared/helpers/index.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import type {
  IDeleteDepreciationCategoryParams,
  IDeleteDepreciationCategoryQuery,
  IGetAllDepreciationCategoriesQuery,
  IGetAllDepreciationCategoriesResult,
  IGetDepreciationCategoriesByIdsQuery,
  IInsertDepreciationCategoryParams,
  IInsertDepreciationCategoryQuery,
  IUpdateDepreciationCategoryParams,
  IUpdateDepreciationCategoryQuery,
} from '../types.js';

const getAllDepreciationCategories = sql<IGetAllDepreciationCategoriesQuery>`
  SELECT *
  FROM accounter_schema.depreciation_categories`;

const getDepreciationCategoriesByIds = sql<IGetDepreciationCategoriesByIdsQuery>`
  SELECT *
  FROM accounter_schema.depreciation_categories
  WHERE id IN $$depreciationCategoriesIds;`;

// A row of the statutory list (is_system) is read-only: it is shared by all businesses, and its
// rate is what every one of them depreciates by, in every year.
const updateDepreciationCategory = sql<IUpdateDepreciationCategoryQuery>`
  UPDATE accounter_schema.depreciation_categories
  SET
  name = COALESCE(
    $name,
    name
  ),
  percentage = COALESCE(
    $percentage,
    percentage
  )
  WHERE
    id = $depreciationCategoryId
    AND is_system = FALSE
  RETURNING *;`;

const insertDepreciationCategory = sql<IInsertDepreciationCategoryQuery>`
  INSERT INTO accounter_schema.depreciation_categories (name, percentage)
  VALUES ($name!, $percentage!)
  RETURNING *`;

// A row of the statutory list (is_system) is never deleted: it would only come back on the next
// correction of the list.
const deleteDepreciationCategory = sql<IDeleteDepreciationCategoryQuery>`
  DELETE FROM accounter_schema.depreciation_categories
  WHERE id = $depreciationCategoryId
    AND is_system = FALSE
  RETURNING id;
`;

@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class DepreciationCategoriesProvider {
  cache = getCacheInstance({
    stdTTL: 60 * 60 * 24, // 24 hours
  });

  constructor(private dbProvider: DBProvider) {}

  public getAllDepreciationCategories() {
    const data = this.cache.get<Array<IGetAllDepreciationCategoriesResult>>(
      'all-depreciation-categories',
    );
    if (data) {
      return Promise.resolve(data);
    }
    return getAllDepreciationCategories.run(undefined, this.dbProvider).then(data => {
      this.cache.set('all-depreciation-categories', data, 60 * 60 * 24);
      return data;
    });
  }

  private async batchDepreciationCategoriesByIds(depreciationCategoriesIds: readonly string[]) {
    const categories = await getDepreciationCategoriesByIds.run(
      {
        depreciationCategoriesIds,
      },
      this.dbProvider,
    );
    return findByKeys(depreciationCategoriesIds, categories, category => category.id);
  }

  public getDepreciationCategoriesByIdLoader = new DataLoader(
    (ids: readonly string[]) => this.batchDepreciationCategoriesByIds(ids),
    {
      cacheKeyFn: key => `depreciation-category-${key}`,
      cacheMap: this.cache,
    },
  );

  public updateDepreciationCategory(params: IUpdateDepreciationCategoryParams) {
    this.clearCache();
    return updateDepreciationCategory.run(params, this.dbProvider);
  }

  public insertDepreciationCategory(params: IInsertDepreciationCategoryParams) {
    this.clearCache();
    return insertDepreciationCategory.run(params, this.dbProvider);
  }

  public deleteDepreciationCategory(params: IDeleteDepreciationCategoryParams) {
    this.cache.clear();
    return deleteDepreciationCategory.run(params, this.dbProvider);
  }

  public clearCache() {
    this.cache.clear();
  }
}
