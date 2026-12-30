import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { connectTestDb } from '../../../../__tests__/helpers/db-connection.js';
import { runMigrationsIfNeeded } from '../../../../__tests__/helpers/db-migrations.js';
import { DBProvider } from '../../../app-providers/db.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import type { BusinessesOperationProvider } from '../businesses-operation.provider.js';
import type { BusinessesProvider } from '../businesses.provider.js';
import { FinancialEntitiesProvider } from '../financial-entities.provider.js';
import type { TaxCategoriesProvider } from '../tax-categories.provider.js';
import { ClassificationHistoryProvider } from '../classification-history.provider.js';

/**
 * A financial entity's own IRS code against a real database: an update that leaves it out keeps
 * it, a new one replaces it, and `clearIrsCode` drops it, so the entity follows its sort code's
 * default IRS code again. A new code that only repeats that default is not stored.
 */

let pool: Pool;

const OWNER = randomUUID();
const ENTITY = randomUUID();
const SUPPLIES = 9301;
const TRAVEL = 9302;
const DATED = 9303;

function createProvider(): FinancialEntitiesProvider {
  const authContextProvider = {
    getAuthContext: () =>
      Promise.resolve({
        authType: 'apiKey' as const,
        token: 'test-token',
        tenant: { businessId: OWNER },
        user: {
          userId: 'api-key:test',
          email: '',
          roleId: 'admin',
          permissions: [],
          emailVerified: true,
          permissionsVersion: 0,
        },
      }),
  } as unknown as AuthContextProvider;
  const db = new TenantAwareDBClient(new DBProvider(pool), authContextProvider);
  return new FinancialEntitiesProvider(
    db,
    { invalidateBusinessById: () => undefined } as unknown as BusinessesProvider,
    {} as BusinessesOperationProvider,
    { invalidateTaxCategoryById: () => undefined } as unknown as TaxCategoriesProvider,
    // The owner has no admin context and no ledger lock: this suite is about what is stored.
    {
      getVerifiedAdminContext: async () => ({ ownerId: OWNER }),
      getLedgerLockForUpdate: async () => null,
    } as never,
    { log: async () => undefined } as never,
    { getLockedPeriodUse: async () => null } as never,
    new ClassificationHistoryProvider(db),
  );
}

async function storedIrsCode(): Promise<number | null> {
  const { rows } = await pool.query<{ irs_code: number | null }>(
    'SELECT irs_code FROM accounter_schema.financial_entities WHERE id = $1',
    [ENTITY],
  );
  return rows[0]!.irs_code;
}

async function cleanUp() {
  await pool.query('DELETE FROM accounter_schema.sort_code_classification_history WHERE owner_id = $1', [OWNER]);
  await pool.query(
    'DELETE FROM accounter_schema.financial_entity_classification_history WHERE owner_id = $1',
    [OWNER],
  );
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE owner_id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.sort_codes WHERE owner_id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.businesses WHERE id = $1', [OWNER]);
  await pool.query('DELETE FROM accounter_schema.financial_entities WHERE id = $1', [OWNER]);
}

beforeAll(async () => {
  pool = await connectTestDb();
  await runMigrationsIfNeeded(pool);
  await cleanUp();

  // `financial_entities.owner_id` references `businesses`, so the owner is created self-owned
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id)
     VALUES ($1, 'irs-code-override owner', 'business', NULL)`,
    [OWNER],
  );
  await pool.query('INSERT INTO accounter_schema.businesses (id, owner_id) VALUES ($1, $1)', [
    OWNER,
  ]);
  await pool.query(
    `INSERT INTO accounter_schema.sort_codes (key, name, default_irs_code, owner_id)
     VALUES ($2, 'Supplies', 2400, $1), ($3, 'Travel', 2500, $1), ($4, 'Dated', 2600, $1)`,
    [OWNER, SUPPLIES, TRAVEL, DATED],
  );
  // DATED had another default IRS code through 2023
  await pool.query(
    `INSERT INTO accounter_schema.sort_code_classification_history
       (owner_id, sort_code_key, field, until_year, int_value)
     VALUES ($1, $2, 'DEFAULT_IRS_CODE', 2023, 2700)`,
    [OWNER, DATED],
  );
  await pool.query(
    `INSERT INTO accounter_schema.financial_entities (id, name, type, owner_id, irs_code)
     VALUES ($1, 'Office supplies', 'tax_category', $2, 2300)`,
    [ENTITY, OWNER],
  );
});

afterAll(async () => {
  await cleanUp();
  // Do NOT close the pool here — it is shared with other concurrently-running suites.
});

describe('FinancialEntitiesProvider.updateFinancialEntity IRS code', () => {
  it('keeps the IRS code when the update leaves it out', async () => {
    await createProvider().updateFinancialEntity({ financialEntityId: ENTITY, name: 'Renamed' });
    expect(await storedIrsCode()).toBe(2300);
  });

  it('keeps the IRS code when the update passes null without clearIrsCode', async () => {
    await createProvider().updateFinancialEntity({
      financialEntityId: ENTITY,
      irsCode: null,
      clearIrsCode: false,
    });
    expect(await storedIrsCode()).toBe(2300);
  });

  it('replaces the IRS code with a new one', async () => {
    await createProvider().updateFinancialEntity({ financialEntityId: ENTITY, irsCode: 2400 });
    expect(await storedIrsCode()).toBe(2400);
  });

  it('clears the IRS code with clearIrsCode', async () => {
    await createProvider().updateFinancialEntity({
      financialEntityId: ENTITY,
      irsCode: null,
      clearIrsCode: true,
    });
    expect(await storedIrsCode()).toBeNull();
  });
});

describe("an IRS code that repeats the sort code's default", () => {
  const store = (sortCode: number | null, irsCode: number | null) =>
    pool.query(
      'UPDATE accounter_schema.financial_entities SET sort_code = $2, irs_code = $3 WHERE id = $1',
      [ENTITY, sortCode, irsCode],
    );

  const update = async (
    fields: Omit<
      Parameters<FinancialEntitiesProvider['updateFinancialEntity']>[0],
      'financialEntityId'
    >,
  ) => {
    const [updated] = await createProvider().updateFinancialEntity({
      financialEntityId: ENTITY,
      ...fields,
    });
    return updated;
  };

  const insert = async (sortCode: number | null, irsCode: number | null) => {
    const [inserted] = await createProvider().insertFinancialEntity({
      ownerId: OWNER,
      name: `New ${randomUUID()}`,
      type: 'tax_category',
      sortCode,
      irsCode,
      isActive: true,
    });
    return inserted;
  };

  it('is not stored on an update', async () => {
    await store(SUPPLIES, 2300);

    expect((await update({ irsCode: 2400 }))?.irs_code).toBeNull();
    expect(await storedIrsCode()).toBeNull();
    // and not when it already follows its sort code
    expect((await update({ irsCode: 2400 }))?.irs_code).toBeNull();
  });

  it('is judged by the sort code the same update moves the entity to', async () => {
    await store(SUPPLIES, null);
    expect(await update({ sortCode: TRAVEL, irsCode: 2500 })).toMatchObject({
      sort_code: TRAVEL,
      irs_code: null,
    });

    await store(SUPPLIES, null);
    expect(await update({ sortCode: TRAVEL, irsCode: 2400 })).toMatchObject({
      sort_code: TRAVEL,
      irs_code: 2400,
    });
  });

  it('stays when it was stored before and is only sent again', async () => {
    await store(SUPPLIES, 2400);

    expect((await update({ name: 'Renamed again', irsCode: 2400 }))?.irs_code).toBe(2400);
  });

  it('is stored when the default was another code in some year the update reaches', async () => {
    await store(DATED, null);
    expect((await update({ irsCode: 2600 }))?.irs_code).toBe(2600);

    await store(DATED, 2300);
    expect((await update({ irsCode: 2600, fromYear: 2024 }))?.irs_code).toBeNull();
  });

  describe('and codes the entity had in earlier years', () => {
    const pastCode = async (untilYear: number, irsCode: number) => {
      await pool.query(
        'DELETE FROM accounter_schema.financial_entity_classification_history WHERE financial_entity_id = $1',
        [ENTITY],
      );
      await pool.query(
        `INSERT INTO accounter_schema.financial_entity_classification_history
           (owner_id, financial_entity_id, field, until_year, int_value)
         VALUES ($1, $2, 'IRS_CODE', $3, $4)`,
        [OWNER, ENTITY, untilYear, irsCode],
      );
    };
    const past = async () => {
      const { rows } = await pool.query(
        `SELECT until_year, int_value FROM accounter_schema.financial_entity_classification_history
         WHERE financial_entity_id = $1 AND field = 'IRS_CODE' ORDER BY until_year`,
        [ENTITY],
      );
      return rows.map(row => [row.until_year, row.int_value]);
    };
    afterEach(() =>
      pool.query(
        'DELETE FROM accounter_schema.financial_entity_classification_history WHERE financial_entity_id = $1',
        [ENTITY],
      ),
    );

    it('keeps them when the current code is sent again with a sort code that has it as default', async () => {
      await store(SUPPLIES, 2500);
      await pastCode(2023, 2300);

      expect(await update({ sortCode: TRAVEL, irsCode: 2500 })).toMatchObject({
        sort_code: TRAVEL,
        irs_code: null,
      });
      expect(await past()).toEqual([[2023, 2300]]);
    });

    it('keeps the ones before the year a change starts from', async () => {
      await store(SUPPLIES, 2350);
      await pastCode(2022, 2300);

      const updated = await update({ sortCode: TRAVEL, irsCode: 2500, fromYear: 2024 });
      expect(updated?.irs_code).toBeNull();
      expect(await past()).toEqual([
        [2022, 2300],
        [2023, 2350],
      ]);
    });

    it('stores the code again when the default was another one after the last of them', async () => {
      await store(SUPPLIES, 2600);
      await pastCode(2021, 2300);

      // DATED had the default 2700 in 2022 and 2023, where the entity reports 2600
      expect((await update({ sortCode: DATED, irsCode: 2600 }))?.irs_code).toBe(2600);
      expect(await past()).toEqual([[2021, 2300]]);
    });

    it('keeps them when the entity already follows its sort code to the code sent', async () => {
      await store(SUPPLIES, null);
      await pastCode(2023, 2300);

      expect((await update({ irsCode: 2400 }))?.irs_code).toBeNull();
      expect(await past()).toEqual([[2023, 2300]]);

      // a year named in the update is a change of the years from it on
      expect((await update({ irsCode: 2400, fromYear: 2022 }))?.irs_code).toBeNull();
      expect(await past()).toEqual([[2021, 2300]]);
    });

    it('replaces them, as any other code does, when a new code is sent for every year', async () => {
      await store(SUPPLIES, 2350);
      await pastCode(2023, 2300);

      expect((await update({ irsCode: 2400 }))?.irs_code).toBeNull();
      expect(await past()).toEqual([]);
    });
  });

  it('is not stored on an insert', async () => {
    expect((await insert(SUPPLIES, 2400))?.irs_code).toBeNull();
    expect((await insert(SUPPLIES, null))?.irs_code).toBeNull();
    expect((await insert(SUPPLIES, 2300))?.irs_code).toBe(2300);
    expect((await insert(null, 2400))?.irs_code).toBe(2400);
    expect((await insert(DATED, 2600))?.irs_code).toBe(2600);
  });

  it('is not stored by the batching loader', async () => {
    const inserted = await createProvider().insertFinancialEntitiesLoader.load({
      ownerId: OWNER,
      name: `New ${randomUUID()}`,
      type: 'business',
      sortCode: SUPPLIES,
      irsCode: 2400,
      isActive: true,
    });
    expect(inserted?.irs_code).toBeNull();
  });

  it('is judged for each entity of a batch, with one read of the defaults', async () => {
    const query = vi.spyOn(TenantAwareDBClient.prototype, 'query');
    const { insertFinancialEntitiesLoader: loader } = createProvider();
    const inserted = await Promise.all(
      [
        [SUPPLIES, 2400],
        [TRAVEL, 2400],
        [TRAVEL, 2500],
        [DATED, 2600],
        [null, 2400],
      ].map(([sortCode, irsCode]) =>
        loader.load({
          ownerId: OWNER,
          name: `New ${randomUUID()}`,
          type: 'business',
          sortCode: sortCode ?? null,
          irsCode: irsCode ?? null,
          isActive: true,
        }),
      ),
    );
    const reads = query.mock.calls.filter(([text]) =>
      /^\s*SELECT[^;]*default_irs_code[^;]*FROM\s+accounter_schema\.sort_codes/i.test(String(text)),
    );
    query.mockRestore();

    expect(inserted.map(entity => (entity as { irs_code: number | null }).irs_code)).toEqual([
      null,
      2400,
      null,
      2600,
      2400,
    ]);
    expect(reads).toHaveLength(1);
  });
});
