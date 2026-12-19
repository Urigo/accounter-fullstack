import { describe, expect, it, vi } from 'vitest';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { TagsProvider } from '../tags.provider.js';

type QueryResult = { rows: unknown[]; rowCount?: number };

function makeProvider(query: (text: string, params?: unknown[]) => Promise<QueryResult>) {
  const db = { query: vi.fn(query) } as unknown as TenantAwareDBClient;
  const adminContextProvider = {
    getVerifiedAdminContext: vi.fn(async () => ({ ownerId: 'owner-1' })),
  } as unknown as AdminContextProvider;
  return new TagsProvider(db, adminContextProvider);
}

describe('TagsProvider cache invalidation', () => {
  it('does not let a tag read during a rename stay cached after the write resolves', async () => {
    let releaseWrite!: () => void;
    const writeGate = new Promise<void>(resolve => {
      releaseWrite = resolve;
    });
    let currentName = 'old name';
    const provider = makeProvider(async text => {
      if (text.includes('UPDATE accounter_schema.tags')) {
        await writeGate;
        currentName = 'new name';
        return { rows: [{ id: 'tag-1', name: currentName }], rowCount: 1 };
      }
      if (text.includes('extended_tags')) {
        return { rows: [{ id: 'tag-1', name: currentName }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });

    await expect(provider.getTagByIDLoader.load('tag-1')).resolves.toEqual({
      id: 'tag-1',
      name: 'old name',
    });

    const rename = provider.renameTag({ id: 'tag-1', newName: 'new name' } as never);
    // A read while the write is in flight must not leave the pre-write row in the loader.
    await expect(provider.getTagByIDLoader.load('tag-1')).resolves.toEqual({
      id: 'tag-1',
      name: 'old name',
    });

    releaseWrite();
    await rename;

    await expect(provider.getTagByIDLoader.load('tag-1')).resolves.toEqual({
      id: 'tag-1',
      name: 'new name',
    });
  });

  it.each([
    [
      'addNewTag',
      (provider: TagsProvider) => provider.addNewTag({ name: 'tag', ownerId: 'owner-1' } as never),
      'INSERT',
    ],
    [
      'renameTag',
      (provider: TagsProvider) =>
        provider.renameTag({ id: 'tag-1', newName: 'renamed' } as never),
      'UPDATE',
    ],
    ['deleteTag', (provider: TagsProvider) => provider.deleteTag({ id: 'tag-1' } as never), 'DELETE'],
    [
      'updateTagParent',
      (provider: TagsProvider) =>
        provider.updateTagParent({ id: 'tag-1', parentId: null } as never),
      'UPDATE',
    ],
  ])('%s clears the tag caches only after the write resolves', async (_name, invoke, prefix) => {
    let releaseWrite!: () => void;
    const writeGate = new Promise<void>(resolve => {
      releaseWrite = resolve;
    });
    const provider = makeProvider(async text => {
      if (new RegExp(`^\\s*${prefix}\\b`, 'i').test(text)) {
        await writeGate;
        return { rows: [{ id: 'tag-1', name: 'tag' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    const clearSpy = vi.spyOn(provider, 'clearCache');

    const pending = invoke(provider);
    await Promise.resolve();
    await Promise.resolve();
    expect(clearSpy).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(clearSpy).toHaveBeenCalledTimes(1);
  });
});
