import { describe, expect, it, vi } from 'vitest';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { FinancialEntitiesProvider } from '../financial-entities.provider.js';

function makeProvider() {
  let releaseWrite: (() => void) | undefined;
  const writeGate = () =>
    new Promise<void>(resolve => {
      releaseWrite = resolve;
    });

  const query = vi.fn(async (text: string) => {
    if (/^\s*(INSERT|UPDATE|DELETE|WITH)\b/i.test(text)) {
      await writeGate();
      if (/^\s*INSERT\b/i.test(text)) {
        return { rows: [{ id: 'new-entity' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    }
    return {
      rows: [{ id: 'entity-1', type: 'business', owner_id: 'owner-1', name: 'Entity' }],
      rowCount: 1,
    };
  });
  const db = { query } as unknown as TenantAwareDBClient;
  const businessesOperationProvider = {
    deleteBusinessById: vi.fn(async () => undefined),
  };
  const businessesProvider = {
    invalidateBusinessById: vi.fn(),
    clearCache: vi.fn(),
    replaceBusiness: vi.fn(async () => undefined),
  };
  const taxCategoriesProvider = {
    invalidateTaxCategoryById: vi.fn(),
    clearCache: vi.fn(),
    replaceTaxCategory: vi.fn(async () => undefined),
  };
  const provider = new FinancialEntitiesProvider(
    db,
    businessesProvider as never,
    businessesOperationProvider as never,
    taxCategoriesProvider as never,
  );
  return {
    provider,
    query,
    releaseWrite: () => releaseWrite?.(),
  };
}

async function waitForWrite(query: ReturnType<typeof vi.fn>): Promise<void> {
  await vi.waitFor(() => {
    expect(
      query.mock.calls.some(([text]) => /^\s*(INSERT|UPDATE|DELETE|WITH)\b/i.test(String(text))),
    ).toBe(true);
  });
}

describe('FinancialEntitiesProvider cache invalidation', () => {
  it('updateFinancialEntity invalidates only after the write resolves', async () => {
    const { provider, query, releaseWrite } = makeProvider();
    const spy = vi.spyOn(provider, 'invalidateFinancialEntityById');

    const pending = provider.updateFinancialEntity({
      financialEntityId: 'entity-1',
      name: 'New name',
    } as never);
    await waitForWrite(query);
    expect(spy).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(spy).toHaveBeenCalledWith('entity-1');
  });

  it('insertFinancialEntity clears the by-id loader only after the insert resolves', async () => {
    const { provider, query, releaseWrite } = makeProvider();
    const clearSpy = vi.spyOn(provider.getFinancialEntityByIdLoader, 'clear');

    const pending = provider.insertFinancialEntity({ type: 'business', name: 'New' } as never);
    await waitForWrite(query);
    expect(clearSpy).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(clearSpy).toHaveBeenCalledWith('new-entity');
  });

  it('deleteFinancialEntityById invalidates only after the delete resolves', async () => {
    const { provider, query, releaseWrite } = makeProvider();
    const spy = vi.spyOn(provider, 'invalidateFinancialEntityById');

    const pending = provider.deleteFinancialEntityById('entity-1');
    await waitForWrite(query);
    expect(spy).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(spy).toHaveBeenCalledWith('entity-1');
  });

  it('replaceFinancialEntity invalidates both entities only after the replacement resolves', async () => {
    const { provider, query, releaseWrite } = makeProvider();
    const spy = vi.spyOn(provider, 'invalidateFinancialEntityById');

    const pending = provider.replaceFinancialEntity('entity-1', 'entity-1');
    await waitForWrite(query);
    expect(spy).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(spy).toHaveBeenCalledWith('entity-1');
  });
});
