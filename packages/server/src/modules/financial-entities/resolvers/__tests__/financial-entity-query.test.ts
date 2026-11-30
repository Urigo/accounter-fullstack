import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FinancialEntitiesProvider } from '../../providers/financial-entities.provider.js';
import { financialEntitiesResolvers } from '../financial-entities.resolver.js';

const ID = 'aa000000-0000-4000-8000-000000000404';

function makeInjector(load: () => Promise<unknown>) {
  const providers = new Map<unknown, unknown>([
    [FinancialEntitiesProvider, { getFinancialEntityByIdLoader: { load } }],
  ]);
  return { get: (token: unknown) => providers.get(token) } as unknown as Injector;
}

/** The generated resolver type is a function or a `{ resolve }` object; unwrap whichever it is */
function financialEntityQuery(id: string, injector: Injector): Promise<unknown> {
  const resolver = financialEntitiesResolvers.Query?.financialEntity as unknown;
  const resolve =
    typeof resolver === 'function' ? resolver : (resolver as { resolve: unknown }).resolve;
  return (
    resolve as (parent: unknown, args: unknown, context: unknown, info: unknown) => Promise<unknown>
  )({}, { id }, { injector }, {});
}

describe('Query.financialEntity', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns the financial entity when the loader finds one', async () => {
    const entity = { id: ID, name: 'Some Entity' };

    await expect(financialEntityQuery(ID, makeInjector(async () => entity))).resolves.toBe(entity);
  });

  it('throws a NOT_FOUND GraphQLError naming the id on a miss', async () => {
    const error = await financialEntityQuery(
      ID,
      makeInjector(async () => undefined),
    ).catch((error: unknown) => error);

    expect(error).toBeInstanceOf(GraphQLError);
    expect((error as GraphQLError).extensions['code']).toBe('NOT_FOUND');
    expect((error as GraphQLError).message).toBe(`Financial entity ID="${ID}" not found`);
  });

  it('rethrows a loader failure as a plain Error that does not claim "not found"', async () => {
    const error = await financialEntityQuery(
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
