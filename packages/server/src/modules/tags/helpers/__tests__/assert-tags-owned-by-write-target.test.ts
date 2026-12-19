import { describe, expect, it, vi } from 'vitest';
import type { Injector } from 'graphql-modules';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { TagsProvider } from '../../providers/tags.provider.js';
import { assertTagsOwnedByWriteTarget } from '../assert-tags-owned-by-write-target.js';

const OWNER_ID = 'bb000000-0000-4000-8000-000000000001';
const OTHER_OWNER_ID = 'bb000000-0000-4000-8000-000000000002';
const TAG_A = 'aa000000-0000-4000-8000-00000000000a';
const TAG_B = 'aa000000-0000-4000-8000-00000000000b';
const FOREIGN_TAG = 'aa000000-0000-4000-8000-00000000000f';
const UNKNOWN_TAG = 'aa000000-0000-4000-8000-0000000000ff';

function setup() {
  const loadMany = vi.fn(async (ids: readonly string[]) =>
    ids.map(id => {
      if (id === TAG_A || id === TAG_B) {
        return { id, owner_id: OWNER_ID };
      }
      if (id === FOREIGN_TAG) {
        return { id, owner_id: OTHER_OWNER_ID };
      }
      return undefined;
    }),
  );
  const getVerifiedAdminContext = vi.fn(async () => ({ ownerId: OWNER_ID }));
  const injector = {
    get: (token: unknown) => {
      if (token === TagsProvider) return { getTagByIDLoader: { loadMany } };
      if (token === AdminContextProvider) return { getVerifiedAdminContext };
      throw new Error('unexpected provider requested');
    },
  } as unknown as Injector;
  return { injector, loadMany, getVerifiedAdminContext };
}

describe('assertTagsOwnedByWriteTarget', () => {
  it('returns de-duplicated ids when every tag belongs to the write target', async () => {
    const { injector, loadMany } = setup();

    await expect(
      assertTagsOwnedByWriteTarget(injector, [TAG_A, TAG_A, TAG_B]),
    ).resolves.toEqual([TAG_A, TAG_B]);

    expect(loadMany).toHaveBeenCalledWith([TAG_A, TAG_B]);
  });

  it('does not load anything for an empty list', async () => {
    const injector = {
      get: vi.fn(() => {
        throw new Error('unexpected provider requested');
      }),
    } as unknown as Injector;

    await expect(assertTagsOwnedByWriteTarget(injector, [])).resolves.toEqual([]);
    expect(injector.get).not.toHaveBeenCalled();
  });

  it('refuses unknown tags, naming them', async () => {
    const { injector } = setup();

    await expect(
      assertTagsOwnedByWriteTarget(injector, [TAG_A, UNKNOWN_TAG]),
    ).rejects.toThrow(`Unknown tag id(s): ${UNKNOWN_TAG}`);
  });

  it('refuses a tag owned by another business, naming it and the target', async () => {
    const { injector } = setup();

    await expect(
      assertTagsOwnedByWriteTarget(injector, [TAG_A, FOREIGN_TAG], 'the charge being created'),
    ).rejects.toThrow(
      `Tag id(s) belong to a different business than the charge being created: ${FOREIGN_TAG}`,
    );
  });
});
