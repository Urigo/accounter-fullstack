import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import type { Environment } from '../../../../shared/types/index.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { GreenInvoiceTokenCacheProvider } from '../../../app-providers/green-invoice-token-cache.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { ProviderCredentialsProvider } from '../provider-credentials.provider.js';

const TENANT_A = '00000000-0000-0000-0000-0000000d7c00';
const TENANT_B = '00000000-0000-0000-0000-0000000d7c01';
const CREDITS_CATEGORY_A = '00000000-0000-0000-0000-0000000d7c02';
const FEES_CATEGORY_A = '00000000-0000-0000-0000-0000000d7c03';
const CATEGORY_B = '00000000-0000-0000-0000-0000000d7c04';

const env = { credentialsEncryptionKey: 'a'.repeat(64) } as unknown as Environment;

let pool: Pool;

function createProvider(tenantId: string) {
  const authContextProvider = {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId: tenantId },
        user: {
          userId: 'api-key:test',
          auth0UserId: null,
          email: '',
          roleId: 'admin',
          permissions: [],
          emailVerified: true,
          permissionsVersion: 0,
        },
      }),
  } as unknown as AuthContextProvider;
  const db = new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
  return new ProviderCredentialsProvider(db, env, new GreenInvoiceTokenCacheProvider());
}

async function seedTenant(id: string, name: string) {
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, $2, 'business', NULL)
     ON CONFLICT (id) DO NOTHING`,
    [id, name],
  );
  await pool.query(
    `INSERT INTO accounter_schema.businesses (id, owner_id, country)
     VALUES ($1, $1, 'ISR')
     ON CONFLICT (id) DO NOTHING`,
    [id],
  );
}

async function seedTaxCategory(id: string, ownerId: string, name: string) {
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, $2, 'tax_category', $3)
     ON CONFLICT (id) DO NOTHING`,
    [id, name, ownerId],
  );
  await pool.query(
    `INSERT INTO accounter_schema.tax_categories (id, owner_id)
     VALUES ($1, $2)
     ON CONFLICT (id) DO NOTHING`,
    [id, ownerId],
  );
}

async function deleteTaxCategory(id: string) {
  await pool.query('DELETE FROM accounter_schema.tax_categories WHERE id = $1', [id]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [id]);
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await seedTenant(TENANT_A, 'provider-tax-categories-test-a');
  await seedTenant(TENANT_B, 'provider-tax-categories-test-b');
  await seedTaxCategory(CREDITS_CATEGORY_A, TENANT_A, 'Provider credits');
  await seedTaxCategory(FEES_CATEGORY_A, TENANT_A, 'Provider fees');
  await seedTaxCategory(CATEGORY_B, TENANT_B, 'Provider credits (other tenant)');
});

beforeEach(async () => {
  await pool.query('DELETE FROM accounter_schema.provider_credentials WHERE owner_id = ANY($1)', [
    [TENANT_A, TENANT_B],
  ]);
});

afterAll(async () => {
  await pool.query('DELETE FROM accounter_schema.provider_credentials WHERE owner_id = ANY($1)', [
    [TENANT_A, TENANT_B],
  ]);
  for (const id of [CATEGORY_B, FEES_CATEGORY_A, CREDITS_CATEGORY_A]) {
    await deleteTaxCategory(id);
  }
  for (const id of [TENANT_B, TENANT_A]) {
    await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [id]);
    await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [id]);
  }
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

describe('provider tax categories', () => {
  it("round-trips through the tenant's statuses, without moving configuredAt", async () => {
    const provider = createProvider(TENANT_A);
    await provider.setCredentials('deel', { apiToken: 'token' });
    const [before] = await createProvider(TENANT_A).getProviderStatuses();
    expect(before).toMatchObject({ prepaidCreditsTaxCategoryId: null, feesTaxCategoryId: null });

    await provider.setProviderTaxCategories('deel', {
      prepaidCreditsTaxCategoryId: CREDITS_CATEGORY_A,
      feesTaxCategoryId: FEES_CATEGORY_A,
    });

    const [after] = await createProvider(TENANT_A).getProviderStatuses();
    expect(after).toMatchObject({
      prepaidCreditsTaxCategoryId: CREDITS_CATEGORY_A,
      feesTaxCategoryId: FEES_CATEGORY_A,
    });
    expect(after.configuredAt).toBe(before.configuredAt);
  });

  it('keeps a category left out, clears one set to null, and keeps both when the token rotates', async () => {
    const provider = createProvider(TENANT_A);
    await provider.setCredentials('deel', { apiToken: 'token' });
    await provider.setProviderTaxCategories('deel', {
      prepaidCreditsTaxCategoryId: CREDITS_CATEGORY_A,
      feesTaxCategoryId: FEES_CATEGORY_A,
    });

    await provider.setCredentials('deel', { apiToken: 'rotated-token' });
    await provider.setProviderTaxCategories('deel', { feesTaxCategoryId: null });

    const [status] = await createProvider(TENANT_A).getProviderStatuses();
    expect(status).toMatchObject({
      prepaidCreditsTaxCategoryId: CREDITS_CATEGORY_A,
      feesTaxCategoryId: null,
    });
  });

  it("refuses another tenant's tax category, and a provider not connected", async () => {
    const providerB = createProvider(TENANT_B);

    await expect(
      providerB.setProviderTaxCategories('deel', { feesTaxCategoryId: null }),
    ).rejects.toMatchObject({ extensions: { code: 'NOT_FOUND' } });

    await providerB.setCredentials('deel', { apiToken: 'token-b' });
    await expect(
      providerB.setProviderTaxCategories('deel', {
        prepaidCreditsTaxCategoryId: CATEGORY_B,
        feesTaxCategoryId: FEES_CATEGORY_A,
      }),
    ).rejects.toMatchObject({ extensions: { code: 'BAD_USER_INPUT' } });

    const [status] = await createProvider(TENANT_B).getProviderStatuses();
    expect(status).toMatchObject({ prepaidCreditsTaxCategoryId: null, feesTaxCategoryId: null });
  });

  it('clears a tax category when it is deleted', async () => {
    const TEMP_CATEGORY = '00000000-0000-0000-0000-0000000d7c05';
    await seedTaxCategory(TEMP_CATEGORY, TENANT_A, 'Provider credits (temporary)');
    const provider = createProvider(TENANT_A);
    await provider.setCredentials('deel', { apiToken: 'token' });
    await provider.setProviderTaxCategories('deel', {
      prepaidCreditsTaxCategoryId: TEMP_CATEGORY,
    });

    await deleteTaxCategory(TEMP_CATEGORY);

    const [status] = await createProvider(TENANT_A).getProviderStatuses();
    expect(status.prepaidCreditsTaxCategoryId).toBeNull();
  });
});
