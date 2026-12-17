import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { BusinessesProvider } from '../../providers/businesses.provider.js';
import { FinancialEntitiesProvider } from '../../providers/financial-entities.provider.js';
import { TaxCategoriesProvider } from '../../providers/tax-categories.provider.js';
import { businessesResolvers, describeBusinessInsertError } from '../businesses.resolver.js';

/**
 * `insertNewBusiness` writes the financial entity, the business row and (optionally) the tax
 * category match. All of them run in one transaction on its client, so a failure in any rolls all
 * back, and the caller learns why when the cause is one it can fix (a country the database does
 * not know).
 */

const OWNER_ID = 'aa000000-0000-4000-8000-000000000001';
const ENTITY_ID = 'bb000000-0000-4000-8000-000000000001';
const TAX_CATEGORY_ID = 'cc000000-0000-4000-8000-000000000001';

function callInsertNewBusiness(injector: Injector, fields: Record<string, unknown>) {
  const resolver = businessesResolvers.Mutation?.insertNewBusiness as unknown;
  const resolve =
    typeof resolver === 'function' ? resolver : (resolver as { resolve: unknown }).resolve;
  return (
    resolve as (parent: unknown, args: unknown, context: unknown, info: unknown) => Promise<unknown>
  )({}, { fields }, { injector }, {});
}

describe('insertNewBusiness', () => {
  const txClient = { query: vi.fn() };
  const transactionOutcome = vi.fn();
  const transaction = vi.fn(async (fn: (client: unknown) => Promise<unknown>) => {
    try {
      const result = await fn(txClient);
      transactionOutcome('commit');
      return result;
    } catch (error) {
      transactionOutcome('rollback');
      throw error;
    }
  });
  const insertFinancialEntity = vi.fn();
  const deleteFinancialEntityById = vi.fn();
  const insertBusiness = vi.fn();
  const insertBusinessTaxCategory = vi.fn();
  const injector = {
    get: (token: unknown) => {
      if (token === AdminContextProvider) {
        return { getVerifiedAdminContext: async () => ({ ownerId: OWNER_ID }) };
      }
      if (token === TenantAwareDBClient) {
        return { transaction };
      }
      if (token === FinancialEntitiesProvider) {
        return { insertFinancialEntity, deleteFinancialEntityById };
      }
      if (token === BusinessesProvider) {
        return { insertBusiness };
      }
      if (token === TaxCategoriesProvider) {
        return { insertBusinessTaxCategory };
      }
      throw new Error(`Unexpected provider ${String(token)}`);
    },
  } as unknown as Injector;

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    transaction.mockClear();
    transactionOutcome.mockReset();
    insertFinancialEntity
      .mockReset()
      .mockResolvedValue([{ id: ENTITY_ID, owner_id: OWNER_ID, name: 'Vendor' }]);
    deleteFinancialEntityById.mockReset();
    insertBusiness.mockReset();
    insertBusinessTaxCategory.mockReset().mockResolvedValue([{ business_id: ENTITY_ID }]);
  });

  it('returns the created business, with every insert on the transaction client', async () => {
    insertBusiness.mockResolvedValue({ id: ENTITY_ID, country: 'USA' });

    await expect(
      callInsertNewBusiness(injector, {
        name: 'Vendor',
        country: 'USA',
        taxCategory: TAX_CATEGORY_ID,
      }),
    ).resolves.toMatchObject({ id: ENTITY_ID, name: 'Vendor', country: 'USA' });

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transactionOutcome).toHaveBeenCalledWith('commit');
    expect(insertFinancialEntity).toHaveBeenCalledWith(
      expect.objectContaining({ ownerId: OWNER_ID, name: 'Vendor', type: 'business' }),
      txClient,
    );
    expect(insertBusiness).toHaveBeenCalledWith(
      expect.objectContaining({ id: ENTITY_ID, country: 'USA' }),
      txClient,
    );
    expect(insertBusinessTaxCategory).toHaveBeenCalledWith(
      { businessId: ENTITY_ID, ownerId: OWNER_ID, taxCategoryId: TAX_CATEGORY_ID },
      txClient,
    );
  });

  it("stores no IRS code of its own for a business created with only a sort code", async () => {
    insertBusiness.mockResolvedValue({ id: ENTITY_ID, country: 'USA' });

    // The injector throws for any provider not listed, so the sort codes are not read either.
    await callInsertNewBusiness(injector, { name: 'Vendor', country: 'USA', sortCode: 880 });

    expect(insertFinancialEntity).toHaveBeenCalledWith(
      expect.objectContaining({ sortCode: 880, irsCode: null }),
      txClient,
    );
  });

  it('stores an IRS code the business is created with', async () => {
    insertBusiness.mockResolvedValue({ id: ENTITY_ID, country: 'USA' });

    await callInsertNewBusiness(injector, {
      name: 'Vendor',
      country: 'USA',
      sortCode: 880,
      irsCode: 2300,
    });

    expect(insertFinancialEntity).toHaveBeenCalledWith(
      expect.objectContaining({ sortCode: 880, irsCode: 2300 }),
      txClient,
    );
  });

  it('rolls back and names the country when the country is unknown', async () => {
    insertBusiness.mockRejectedValue(
      Object.assign(new Error('violates foreign key constraint'), {
        constraint: 'businesses_countries_code_fk',
      }),
    );

    const result = await callInsertNewBusiness(injector, { name: 'Vendor', country: 'USA' });

    expect(result).toEqual({
      __typename: 'CommonError',
      message: 'Failed to create business: country "USA" is not in the countries table',
    });
    expect(transactionOutcome).toHaveBeenCalledWith('rollback');
    expect(deleteFinancialEntityById).not.toHaveBeenCalled();
  });

  it('rolls back when the tax category cannot be attached', async () => {
    insertBusiness.mockResolvedValue({ id: ENTITY_ID, country: 'USA' });
    insertBusinessTaxCategory.mockRejectedValue(new Error('fk violation'));

    await expect(
      callInsertNewBusiness(injector, {
        name: 'Vendor',
        country: 'USA',
        taxCategory: TAX_CATEGORY_ID,
      }),
    ).resolves.toMatchObject({ __typename: 'CommonError' });
    expect(transactionOutcome).toHaveBeenCalledWith('rollback');
    expect(deleteFinancialEntityById).not.toHaveBeenCalled();
  });

  it('keeps unexpected database errors generic', async () => {
    insertBusiness.mockRejectedValue(new Error('duplicate key value: (secret row values)'));

    const result = (await callInsertNewBusiness(injector, { name: 'Vendor', country: 'USA' })) as {
      message: string;
    };

    expect(result.message).toBe('Failed to create business: unexpected error, nothing was created');
    expect(result.message).not.toContain('secret');
  });

  it('rolls back without inserting a business when the entity was not created', async () => {
    insertFinancialEntity.mockResolvedValue([]);

    await expect(
      callInsertNewBusiness(injector, { name: 'Vendor', country: 'USA' }),
    ).resolves.toMatchObject({ __typename: 'CommonError' });
    expect(insertBusiness).not.toHaveBeenCalled();
    expect(transactionOutcome).toHaveBeenCalledWith('rollback');
  });

  it('opens no transaction when the country is missing', async () => {
    await expect(callInsertNewBusiness(injector, { name: 'Vendor' })).resolves.toEqual({
      __typename: 'CommonError',
      message: 'Failed to create business: Country is required to create a new business',
    });
    expect(transaction).not.toHaveBeenCalled();
  });
});

describe('describeBusinessInsertError', () => {
  it('keeps unknown database errors generic', () => {
    expect(describeBusinessInsertError(new Error('relation "x" …'), 'USA')).toBe(
      'unexpected error, nothing was created',
    );
  });
});
