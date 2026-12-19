import DataLoader from 'dataloader';
import { describe, expect, it, vi } from 'vitest';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { TagsProvider } from '../tags.provider.js';
import { ChargeTagsProvider } from '../charge-tags.provider.js';

type TagRow = { id: string; name: string };

function makeProvider() {
  let chargeTags: Array<{ charge_id: string; tag_id: string }> = [];
  let releaseWrite: (() => void) | undefined;
  const writeGate = () =>
    new Promise<void>(resolve => {
      releaseWrite = resolve;
    });

  const db = {
    query: vi.fn(async (text: string, params?: unknown[]) => {
      if (/^\s*INSERT\s+INTO\s+accounter_schema\.charge_tags/i.test(text)) {
        await writeGate();
        const [chargeId, tagId] = params as [string, string];
        chargeTags.push({ charge_id: chargeId, tag_id: tagId });
        return { rows: [], rowCount: 1 };
      }
      if (/^\s*(UPDATE|DELETE)\b/i.test(text)) {
        await writeGate();
        return { rows: [], rowCount: 1 };
      }
      if (text.includes('SELECT *') && text.includes('accounter_schema.charge_tags')) {
        return { rows: [...chargeTags], rowCount: chargeTags.length };
      }
      return { rows: [], rowCount: 0 };
    }),
  } as unknown as TenantAwareDBClient;

  const tagsProvider = {
    getTagByIDLoader: new DataLoader<string, TagRow>(async ids =>
      ids.map(id => ({ id, name: id })),
    ),
  } as unknown as TagsProvider;
  const adminContextProvider = {
    getVerifiedAdminContext: vi.fn(async () => ({ ownerId: 'owner-1' })),
  } as unknown as AdminContextProvider;

  return {
    provider: new ChargeTagsProvider(db, tagsProvider, adminContextProvider),
    releaseWrite: () => releaseWrite?.(),
  };
}

describe('ChargeTagsProvider cache invalidation', () => {
  it('does not keep a charge tag read made during insertChargeTag after the write resolves', async () => {
    const { provider, releaseWrite } = makeProvider();
    const loader = provider.getTagsByChargeIDLoader;

    await expect(loader.load('charge-1')).resolves.toEqual([]);

    const pending = provider.insertChargeTag({
      chargeId: 'charge-1',
      tagId: 'tag-1',
      part: 0,
    } as never);
    await Promise.resolve();

    // In-flight read sees the pre-write state; it must not stay cached after the write.
    await expect(loader.load('charge-1')).resolves.toEqual([]);

    releaseWrite();
    await pending;

    await expect(loader.load('charge-1')).resolves.toEqual([{ id: 'tag-1', name: 'tag-1' }]);
  });

  it.each([
    [
      'clearChargeTags',
      (provider: ChargeTagsProvider) =>
        provider.clearChargeTags({ chargeId: 'charge-1', tagIDs: ['tag-1'] } as never),
      ['charge-1'],
    ],
    [
      'clearAllChargeTags',
      (provider: ChargeTagsProvider) => provider.clearAllChargeTags(['charge-1', 'charge-2']),
      ['charge-1', 'charge-2'],
    ],
    [
      'updateChargeTagPart',
      (provider: ChargeTagsProvider) =>
        provider.updateChargeTagPart({ chargeId: 'charge-1', tagId: 'tag-1', part: 1 } as never),
      ['charge-1'],
    ],
  ])('%s invalidates the charge loader only after the write resolves', async (_name, invoke, ids) => {
    const { provider, releaseWrite } = makeProvider();
    const invalidateSpy = vi.spyOn(provider, 'invalidateTagsByChargeID');

    const pending = invoke(provider);
    await Promise.resolve();
    await Promise.resolve();
    expect(invalidateSpy).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(invalidateSpy.mock.calls.map(([id]) => id)).toEqual(ids);
  });
});
