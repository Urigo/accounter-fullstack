import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { DepreciationCategoriesProvider } from '../depreciation-categories.provider.js';

/* The statutory list in the migrated database, and what the provider does with it. */

const USER_CATEGORY_NAME = `Test category ${Date.now()}`;

let pool: Pool;
let provider: DepreciationCategoriesProvider;

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  provider = new DepreciationCategoriesProvider(new DBProvider(pool));
});

afterAll(async () => {
  await pool.query('DELETE FROM accounter_schema.depreciation_categories WHERE name = $1', [
    USER_CATEGORY_NAME,
  ]);
  await pool.end();
});

describe('DepreciationCategoriesProvider with the statutory list', () => {
  it('reads the official rows with their reference, class and four-decimal rate', async () => {
    const categories = await provider.getAllDepreciationCategories();
    const personalComputers = categories.find(
      category => category.key === 'il-1941-b-electronics-personal-computers',
    );

    expect(personalComputers).toMatchObject({
      is_system: true,
      asset_class: 'COMPUTERS',
      percentage: '33.0000',
    });
    expect(personalComputers?.legal_reference).toContain('תקנות מס הכנסה (פחת), 1941');
    expect(categories.filter(category => category.is_system).length).toBeGreaterThan(150);
  });

  it('does not delete a row of the statutory list', async () => {
    const [official] = (await provider.getAllDepreciationCategories()).filter(
      category => category.key === 'il-1941-b-furniture-general',
    );

    const deleted = await provider.deleteDepreciationCategory({
      depreciationCategoryId: official!.id,
    });

    expect(deleted).toEqual([]);
    const { rowCount } = await pool.query(
      'SELECT 1 FROM accounter_schema.depreciation_categories WHERE id = $1',
      [official!.id],
    );
    expect(rowCount).toBe(1);
  });

  it('does not rename or re-rate a row of the statutory list', async () => {
    const [official] = (await provider.getAllDepreciationCategories()).filter(
      category => category.key === 'il-1941-b-furniture-general',
    );

    const updated = await provider.updateDepreciationCategory({
      depreciationCategoryId: official!.id,
      name: 'Renamed',
      percentage: 50,
    });

    expect(updated).toEqual([]);
    const { rows } = await pool.query(
      'SELECT name, percentage FROM accounter_schema.depreciation_categories WHERE id = $1',
      [official!.id],
    );
    expect(rows).toEqual([{ name: official!.name, percentage: '6.0000' }]);
  });

  it('adds a user category without the columns of the list, changes it and deletes it', async () => {
    const [added] = await provider.insertDepreciationCategory({
      name: USER_CATEGORY_NAME,
      percentage: 12.5,
    });

    expect(added).toMatchObject({
      name: USER_CATEGORY_NAME,
      percentage: '12.5000',
      is_system: false,
      key: null,
      asset_class: null,
    });

    const [changed] = await provider.updateDepreciationCategory({
      depreciationCategoryId: added!.id,
      name: null,
      percentage: 15,
    });
    expect(changed).toMatchObject({ name: USER_CATEGORY_NAME, percentage: '15.0000' });

    const deleted = await provider.deleteDepreciationCategory({
      depreciationCategoryId: added!.id,
    });
    expect(deleted).toEqual([{ id: added!.id }]);
  });
});
