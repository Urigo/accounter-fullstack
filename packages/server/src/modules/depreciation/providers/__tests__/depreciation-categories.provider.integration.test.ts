import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { DepreciationCategoriesProvider } from '../depreciation-categories.provider.js';

/* The statutory list in the migrated database, as the provider reads it. */

let pool: Pool;
let provider: DepreciationCategoriesProvider;

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  provider = new DepreciationCategoriesProvider(new DBProvider(pool));
});

afterAll(async () => {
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
});
