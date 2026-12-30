import type { Injector } from 'graphql-modules';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { FinancialEntitiesProvider } from '../../providers/financial-entities.provider.js';
import { TaxCategoriesProvider } from '../../providers/tax-categories.provider.js';
import { taxCategoriesResolvers } from '../tax-categories.resolver.js';

const ID = 'aa000000-0000-4000-8000-000000000404';

type Fields = Record<string, unknown>;

/** The resolver passes on who is making the change, for the audit log; this caller has no user. */
const ACTING_USER = { userId: null };

function setup(options: { providerError?: Error; financialEntityError?: Error } = {}) {
  const taxCategory = { id: ID, name: 'Some Category' };
  const updateFinancialEntity = vi.fn(async () => {
    if (options.financialEntityError) throw options.financialEntityError;
    return [{}];
  });
  const updateTaxCategory = vi.fn(async () => {
    if (options.providerError) throw options.providerError;
    return [{}];
  });
  const load = vi.fn(async () => taxCategory);
  const providers = new Map<unknown, unknown>([
    [FinancialEntitiesProvider, { updateFinancialEntity }],
    [TaxCategoriesProvider, { updateTaxCategory, taxCategoryByIdLoader: { load } }],
    [AuthContextProvider, { getAuthContext: async () => null }],
    [TenantAwareDBClient, { transaction: (run: () => Promise<unknown>) => run() }],
  ]);
  const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;
  return { injector, taxCategory, updateFinancialEntity, updateTaxCategory };
}

/** The generated resolver type is a function or a `{ resolve }` object; unwrap whichever it is */
function updateTaxCategoryMutation(fields: Fields, injector: Injector): Promise<unknown> {
  const resolver = taxCategoriesResolvers.Mutation?.updateTaxCategory as unknown;
  const resolve =
    typeof resolver === 'function' ? resolver : (resolver as { resolve: unknown }).resolve;
  return (
    resolve as (parent: unknown, args: unknown, context: unknown, info: unknown) => Promise<unknown>
  )({}, { taxCategoryId: ID, fields }, { injector }, {});
}

describe('Mutation.updateTaxCategory', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('passes isActive: null for a name-only update, so the stored flag is kept', async () => {
    const { injector, updateFinancialEntity } = setup();

    await updateTaxCategoryMutation({ name: 'Renamed' }, injector);

    expect(updateFinancialEntity).toHaveBeenCalledTimes(1);
    expect(updateFinancialEntity).toHaveBeenCalledWith(expect.objectContaining({ financialEntityId: ID, name: 'Renamed', isActive: null }), ACTING_USER);
  });

  it.each([true, false, null])('passes an explicit isActive: %s through unchanged', async isActive => {
    const { injector, updateFinancialEntity } = setup();

    await updateTaxCategoryMutation({ isActive }, injector);

    expect(updateFinancialEntity).toHaveBeenCalledWith(expect.objectContaining({ financialEntityId: ID, isActive }), ACTING_USER);
  });

  it('keeps the stored IRS code when irsCode is omitted', async () => {
    const { injector, updateFinancialEntity } = setup();

    await updateTaxCategoryMutation({ name: 'Renamed' }, injector);

    expect(updateFinancialEntity).toHaveBeenCalledWith(expect.objectContaining({ irsCode: null, clearIrsCode: false }), ACTING_USER);
  });

  it('clears the IRS code for an explicit irsCode: null, so the sort code default applies', async () => {
    const { injector, updateFinancialEntity } = setup();

    await updateTaxCategoryMutation({ irsCode: null }, injector);

    expect(updateFinancialEntity).toHaveBeenCalledWith(expect.objectContaining({ financialEntityId: ID, irsCode: null, clearIrsCode: true }), ACTING_USER);
  });

  it('sets an explicit IRS code', async () => {
    const { injector, updateFinancialEntity } = setup();

    await updateTaxCategoryMutation({ irsCode: 2300 }, injector);

    expect(updateFinancialEntity).toHaveBeenCalledWith(expect.objectContaining({ irsCode: 2300, clearIrsCode: false }), ACTING_USER);
  });

  it.each([true, false])('updates only the tax category row for taxExcluded: %s', async taxExcluded => {
    const { injector, updateFinancialEntity, updateTaxCategory } = setup();

    await updateTaxCategoryMutation({ taxExcluded }, injector);

    expect(updateFinancialEntity).not.toHaveBeenCalled();
    expect(updateTaxCategory).toHaveBeenCalledTimes(1);
    expect(updateTaxCategory).toHaveBeenCalledWith(expect.objectContaining({ taxCategoryId: ID, taxExcluded }), ACTING_USER);
  });

  it('returns the reloaded tax category on success', async () => {
    const { injector, taxCategory } = setup();

    await expect(updateTaxCategoryMutation({ name: 'Renamed' }, injector)).resolves.toBe(
      taxCategory,
    );
  });

  it('returns a CommonError when the tax category provider rejects', async () => {
    const { injector } = setup({ providerError: new Error('db down') });

    await expect(updateTaxCategoryMutation({ taxExcluded: true }, injector)).resolves.toEqual({
      __typename: 'CommonError',
      message: `Failed to update tax category ID="${ID}": Error updating tax category for business ID="${ID}"`,
    });
  });

  it('returns a CommonError when the financial entity update rejects', async () => {
    const { injector, updateTaxCategory } = setup({ financialEntityError: new Error('db down') });

    await expect(updateTaxCategoryMutation({ name: 'Renamed' }, injector)).resolves.toEqual({
      __typename: 'CommonError',
      message: `Failed to update tax category ID="${ID}": db down`,
    });
    expect(updateTaxCategory).not.toHaveBeenCalled();
  });
});
