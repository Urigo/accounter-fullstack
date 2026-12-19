import { describe, expect, it, vi } from 'vitest';
import type { Injector } from 'graphql-modules';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { ChargeTagsProvider } from '../../providers/charge-tags.provider.js';
import { TagsProvider } from '../../providers/tags.provider.js';
import { applyChargeTagChanges } from '../batch-charge-tags.helper.js';

const OWNER_ID = 'bb000000-0000-4000-8000-000000000001';
const OTHER_OWNER_ID = 'bb000000-0000-4000-8000-000000000002';
const CHARGE_ID = 'cc000000-0000-4000-8000-000000000001';
const OWN_TAG = 'aa000000-0000-4000-8000-00000000000a';
const REMOVED_TAG = 'aa000000-0000-4000-8000-00000000000b';
const FOREIGN_TAG = 'aa000000-0000-4000-8000-00000000000f';

function setup() {
  const clearChargeTags = vi.fn(async () => []);
  const insertChargeTag = vi.fn(async () => []);
  const loadMany = vi.fn(async (ids: readonly string[]) =>
    ids.map(id => {
      if (id === OWN_TAG || id === REMOVED_TAG) return { id, owner_id: OWNER_ID };
      if (id === FOREIGN_TAG) return { id, owner_id: OTHER_OWNER_ID };
      return undefined;
    }),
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
  return { injector, clearChargeTags, insertChargeTag, loadMany };
}

describe('applyChargeTagChanges tag ownership', () => {
  it('rejects a foreign tag before removing or adding anything', async () => {
    const { injector, clearChargeTags, insertChargeTag } = setup();

    await expect(
      applyChargeTagChanges(injector, [CHARGE_ID], [FOREIGN_TAG], [REMOVED_TAG]),
    ).rejects.toThrow(
      `Tag id(s) belong to a different business than the write target: ${FOREIGN_TAG}`,
    );

    expect(clearChargeTags).not.toHaveBeenCalled();
    expect(insertChargeTag).not.toHaveBeenCalled();
  });

  it('applies valid add/remove changes and de-duplicates the add list', async () => {
    const { injector, clearChargeTags, insertChargeTag } = setup();

    await applyChargeTagChanges(injector, [CHARGE_ID], [OWN_TAG, OWN_TAG], [REMOVED_TAG]);

    expect(clearChargeTags).toHaveBeenCalledWith({ chargeId: CHARGE_ID, tagIDs: [REMOVED_TAG] });
    expect(insertChargeTag).toHaveBeenCalledTimes(1);
    expect(insertChargeTag).toHaveBeenCalledWith({ chargeId: CHARGE_ID, tagId: OWN_TAG });
  });
});
