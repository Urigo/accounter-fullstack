import type { Injector } from 'graphql-modules';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TagsProvider } from '../../../tags/providers/tags.provider.js';
import { businessesResolvers } from '../businesses.resolver.js';

const KNOWN_TAG = { id: 'aa000000-0000-4000-8000-000000000001', name: 'Known' };
const DELETED_TAG_ID = 'aa000000-0000-4000-8000-000000000404';

function makeInjector() {
  const tags = [KNOWN_TAG];
  const tagsProvider = {
    getTagByIDLoader: { load: async (id: string) => tags.find(tag => tag.id === id) },
    getTagByNameLoader: { load: async (name: string) => tags.find(tag => tag.name === name) },
  };
  const providers = new Map<unknown, unknown>([[TagsProvider, tagsProvider]]);
  return { get: (token: unknown) => providers.get(token) } as unknown as Injector;
}

/** The generated resolver type is a function or a `{ resolve }` object; unwrap whichever it is */
function call(resolver: unknown, parent: unknown, injector: Injector): unknown {
  const resolve = typeof resolver === 'function' ? resolver : (resolver as { resolve: unknown }).resolve;
  return (resolve as (parent: unknown, args: unknown, context: unknown, info: unknown) => unknown)(
    parent,
    {},
    { injector },
    {},
  );
}

/** Lets promises settle, so a rejection nobody handles is reported. */
const settle = () => new Promise(resolve => setTimeout(resolve, 10));

describe('business suggestions', () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => unhandled.push(reason);
  beforeEach(() => {
    unhandled.length = 0;
    process.on('unhandledRejection', onUnhandled);
  });
  afterEach(() => {
    process.off('unhandledRejection', onUnhandled);
  });

  const business = {
    id: 'aa000000-0000-4000-8000-0000000000b1',
    suggestion_data: { phrases: ['ACME'], tags: [KNOWN_TAG.id, DELETED_TAG_ID] },
  };

  it('loads no tag when a query does not ask for them, so a deleted one cannot crash the server', async () => {
    // A query for `suggestions { phrases }`: only the parent resolver runs.
    const suggestions = (await call(
      businessesResolvers.LtdFinancialEntity?.suggestions,
      business,
      makeInjector(),
    )) as Record<string, unknown>;
    await settle();

    expect(unhandled).toEqual([]);
    expect(Object.values(suggestions).some(value => value instanceof Promise)).toBe(false);
    expect(suggestions['phrases']).toEqual(['ACME']);
  });

  it('returns the suggested tags that exist, and drops one that was deleted', async () => {
    const injector = makeInjector();
    const suggestions = await call(
      businessesResolvers.LtdFinancialEntity?.suggestions,
      business,
      injector,
    );
    const tags = await call(businessesResolvers.Suggestions?.tags, suggestions, injector);
    await settle();

    expect(unhandled).toEqual([]);
    expect(tags).toEqual([KNOWN_TAG]);
  });
});
