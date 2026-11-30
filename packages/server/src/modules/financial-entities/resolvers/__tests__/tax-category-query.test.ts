import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaxCategoriesProvider } from '../../providers/tax-categories.provider.js';
import { taxCategoriesResolvers } from '../tax-categories.resolver.js';

const ID = 'aa000000-0000-4000-8000-000000000404';

function makeInjector(load: () => Promise<unknown>) {
  const providers = new Map<unknown, unknown>([
    [TaxCategoriesProvider, { taxCategoryByIdLoader: { load } }],
  ]);
  return { get: (token: unknown) => providers.get(token) } as unknown as Injector;
}

/** The generated resolver type is a function or a `{ resolve }` object; unwrap whichever it is */
function taxCategoryQuery(id: string, injector: Injector): Promise<unknown> {
  const resolver = taxCategoriesResolvers.Query?.taxCategory as unknown;
  const resolve =
    typeof resolver === 'function' ? resolver : (resolver as { resolve: unknown }).resolve;
  return (
    resolve as (parent: unknown, args: unknown, context: unknown, info: unknown) => Promise<unknown>
  )({}, { id }, { injector }, {});
}

describe('Query.taxCategory', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns the tax category when the loader finds one', async () => {
    const taxCategory = { id: ID, name: 'Some Category' };

    await expect(taxCategoryQuery(ID, makeInjector(async () => taxCategory))).resolves.toBe(
      taxCategory,
    );
  });

  it('throws a NOT_FOUND GraphQLError naming the id on a miss', async () => {
    const error = await taxCategoryQuery(
      ID,
      makeInjector(async () => undefined),
    ).catch((error: unknown) => error);

    expect(error).toBeInstanceOf(GraphQLError);
    expect((error as GraphQLError).extensions['code']).toBe('NOT_FOUND');
    expect((error as GraphQLError).message).toBe(`Tax category with ID="${ID}" not found`);
  });

  it('rethrows a loader failure as a plain Error that does not claim "not found"', async () => {
    const error = await taxCategoryQuery(
      ID,
      makeInjector(async () => {
        throw new Error('connection terminated');
      }),
    ).catch((error: unknown) => error);

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(GraphQLError);
    expect((error as Error).message).not.toMatch(/not found/i);
  });
});
