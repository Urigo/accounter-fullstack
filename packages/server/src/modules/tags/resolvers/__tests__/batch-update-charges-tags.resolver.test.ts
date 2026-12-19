import { describe, expect, it, vi } from 'vitest';
import type { Injector } from 'graphql-modules';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { ChargeTagsProvider } from '../../providers/charge-tags.provider.js';
import { TagsProvider } from '../../providers/tags.provider.js';
import { tagsResolvers } from '../tags.resolvers.js';

const OWNER_ID = 'bb000000-0000-4000-8000-000000000001';
const OTHER_OWNER_ID = 'bb000000-0000-4000-8000-000000000002';
const CHARGE_ID = 'cc000000-0000-4000-8000-000000000001';
const FOREIGN_TAG = 'aa000000-0000-4000-8000-0000000000f';

type Resolver = (
  parent: unknown,
  args: { chargeIds: string[]; addTagIds?: string[]; removeTagIds?: string[] },
  context: { injector: Injector },
) => Promise<{ __typename?: string; message?: string }>;

const batchUpdateChargesTags = tagsResolvers.Mutation!
  .batchUpdateChargesTags as unknown as Resolver;

function setup() {
  const clearChargeTags = vi.fn(async () => []);
  const insertChargeTag = vi.fn(async () => []);
  const loadMany = vi.fn(async (ids: readonly string[]) =>
    ids.map(id => ({ id, owner_id: id === FOREIGN_TAG ? OTHER_OWNER_ID : OWNER_ID })),
  );
  const injector = {
    get: (token: unknown) => {
      if (token === TagsProvider) return { getTagByIDLoader: { loadMany } };
      if (token === AdminContextProvider) {
        return { getVerifiedAdminContext: async () => ({ ownerId: OWNER_ID }) };
      }
      if (token === ChargeTagsProvider) return { clearChargeTags, insertChargeTag };
      throw new Error('unexpected provider requested');
    },
  } as unknown as Injector;
  return { injector, clearChargeTags, insertChargeTag };
}

describe('Mutation.batchUpdateChargesTags tag ownership', () => {
  it('returns a CommonError naming the foreign tag and writes nothing', async () => {
    const { injector, clearChargeTags, insertChargeTag } = setup();

    const result = await batchUpdateChargesTags(
      null,
      { chargeIds: [CHARGE_ID], addTagIds: [FOREIGN_TAG], removeTagIds: [] },
      { injector },
    );

    expect(result).toMatchObject({
      __typename: 'CommonError',
      message: `Tag id(s) belong to a different business than the write target: ${FOREIGN_TAG}`,
    });
    expect(clearChargeTags).not.toHaveBeenCalled();
    expect(insertChargeTag).not.toHaveBeenCalled();
  });
});
