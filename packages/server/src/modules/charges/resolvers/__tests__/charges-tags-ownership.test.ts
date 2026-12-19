import { describe, expect, it, vi } from 'vitest';
import type { Injector } from 'graphql-modules';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { TagsProvider } from '../../../tags/providers/tags.provider.js';
import { ChargesProvider } from '../../providers/charges.provider.js';
import { chargesResolvers } from '../charges.resolver.js';

const OWNER_ID = 'bb000000-0000-4000-8000-000000000001';
const OTHER_OWNER_ID = 'bb000000-0000-4000-8000-000000000002';
const CHARGE_ID = 'cc000000-0000-4000-8000-000000000001';
const FOREIGN_TAG = 'aa000000-0000-4000-8000-00000000000f';

type Resolver = (
  parent: unknown,
  args: { chargeId?: string; chargeIds?: string[]; fields: { tags: Array<{ id: string }> } },
  context: { injector: Injector },
) => Promise<{ __typename?: string; message?: string }>;

const updateCharge = chargesResolvers.Mutation!.updateCharge as unknown as Resolver;
const batchUpdateCharges = chargesResolvers.Mutation!.batchUpdateCharges as unknown as Resolver;

function setup() {
  const updateCharge = vi.fn();
  const batchUpdateCharges = vi.fn();
  const loadMany = vi.fn(async (ids: readonly string[]) =>
    ids.map(id => ({ id, owner_id: id === FOREIGN_TAG ? OTHER_OWNER_ID : OWNER_ID })),
  );
  const injector = {
    get: (token: unknown) => {
      if (token === TagsProvider) return { getTagByIDLoader: { loadMany } };
      if (token === AdminContextProvider) {
        return { getVerifiedAdminContext: async () => ({ ownerId: OWNER_ID }) };
      }
      if (token === ChargesProvider) return { updateCharge, batchUpdateCharges };
      throw new Error('unexpected provider requested');
    },
  } as unknown as Injector;
  return { injector };
}

describe('charges tag writes reject foreign tags before updating', () => {
  it('updateCharge returns a CommonError naming the foreign tag and does not update the charge', async () => {
    const { injector } = setup();

    const result = await updateCharge(
      null,
      { chargeId: CHARGE_ID, fields: { tags: [{ id: FOREIGN_TAG }] } },
      { injector },
    );

    expect(result).toMatchObject({
      __typename: 'CommonError',
      message: `Tag id(s) belong to a different business than the write target: ${FOREIGN_TAG}`,
    });
    expect(injector.get(ChargesProvider).updateCharge).not.toHaveBeenCalled();
  });

  it('batchUpdateCharges returns a CommonError naming the foreign tag and does not update charges', async () => {
    const { injector } = setup();

    const result = await batchUpdateCharges(
      null,
      { chargeIds: [CHARGE_ID], fields: { tags: [{ id: FOREIGN_TAG }] } },
      { injector },
    );

    expect(result).toMatchObject({
      __typename: 'CommonError',
      message: `Tag id(s) belong to a different business than the write target: ${FOREIGN_TAG}`,
    });
    expect(injector.get(ChargesProvider).batchUpdateCharges).not.toHaveBeenCalled();
  });
});
