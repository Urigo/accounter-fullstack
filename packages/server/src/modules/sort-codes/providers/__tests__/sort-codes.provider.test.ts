import { describe, expect, it, vi } from 'vitest';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { SortCodesProvider } from '../sort-codes.provider.js';

type SortCodeRow = {
  key: number;
  name: string;
  default_irs_code: number | null;
  owner_id: string;
};

function createProvider(rows: SortCodeRow[] = [], ownerId = 'owner-a') {
  const query = vi.fn().mockResolvedValue({ rows, rowCount: rows.length });
  const db = {
    query,
  } as unknown as TenantAwareDBClient;

  const getVerifiedAdminContext = vi.fn().mockResolvedValue({ ownerId });
  const adminContextProvider = {
    getVerifiedAdminContext,
  } as unknown as AdminContextProvider;

  return {
    provider: new SortCodesProvider(db, adminContextProvider),
    db,
    query,
    getVerifiedAdminContext,
  };
}

describe('SortCodesProvider.updateSortCode', () => {
  it('injects the context ownerId into the update query values (regression for #3787)', async () => {
    const { provider, query, getVerifiedAdminContext } = createProvider([], 'owner-a');

    await provider.updateSortCode({ key: 100, name: 'New Name', defaultIrsCode: undefined });

    expect(getVerifiedAdminContext).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledTimes(1);

    const [queryText, values] = query.mock.calls[0];
    expect(queryText).toContain('UPDATE accounter_schema.sort_codes');
    // The WHERE clause is scoped by both key and owner_id; the ownerId must be supplied.
    expect(values).toContain('owner-a');
  });

  it('forwards key, name and defaultIrsCode to the update query', async () => {
    const { provider, query } = createProvider([], 'owner-a');

    await provider.updateSortCode({ key: 100, name: 'New Name', defaultIrsCode: 42 });

    const [, values] = query.mock.calls[0];
    expect(values).toContain(100);
    expect(values).toContain('New Name');
    expect(values).toContain(42);
    expect(values).toContain('owner-a');
  });

  it('clears the cached sort codes after an update', async () => {
    const { provider, query } = createProvider(
      [{ key: 100, name: 'Old', default_irs_code: null, owner_id: 'owner-a' }],
      'owner-a',
    );

    await provider.getAllSortCodes();
    expect(query).toHaveBeenCalledTimes(1);

    // cache hit: no additional query
    await provider.getAllSortCodes();
    expect(query).toHaveBeenCalledTimes(1);

    await provider.updateSortCode({ key: 100, name: 'New', defaultIrsCode: undefined });

    // cache was cleared, so the next read re-queries
    await provider.getAllSortCodes();
    expect(query).toHaveBeenCalledTimes(3);
  });
});

describe('SortCodesProvider.addSortCode', () => {
  it('injects the context ownerId into the insert query values', async () => {
    const { provider, query, getVerifiedAdminContext } = createProvider([], 'owner-b');

    await provider.addSortCode({ key: 200, name: 'Cash', defaultIrsCode: undefined });

    expect(getVerifiedAdminContext).toHaveBeenCalledTimes(1);
    const [queryText, values] = query.mock.calls[0];
    expect(queryText).toContain('INSERT INTO accounter_schema.sort_codes');
    expect(values).toContain('owner-b');
    expect(values).toContain(200);
    expect(values).toContain('Cash');
  });
});

describe('SortCodesProvider tax treatment', () => {
  it('gives a new sort code without a treatment the standard one of its key', async () => {
    const { provider, query } = createProvider([], 'owner-a');

    await provider.addSortCode({ key: 931, name: 'Reserves', defaultIrsCode: undefined });

    const [, values] = query.mock.calls[0];
    expect(values).toContain('RESERVES');
  });

  it('keeps an explicit null treatment, even on a standard key', async () => {
    const { provider, query } = createProvider([], 'owner-a');

    await provider.addSortCode({ key: 931, name: 'Salaries', taxTreatment: null });

    const [, values] = query.mock.calls[0];
    expect(values).not.toContain('RESERVES');
  });

  it('gives a key outside the standard chart no treatment', async () => {
    const { provider, query } = createProvider([], 'owner-a');

    await provider.addSortCode({ key: 100, name: 'Bank' });

    const [, values] = query.mock.calls[0];
    expect(values).toEqual(expect.arrayContaining([null]));
    expect(values).not.toContain('RESERVES');
  });

  it('suggests the standard treatments in a bulk insert (SHAAM import)', async () => {
    const { provider, query } = createProvider([], 'owner-a');

    await provider.addSortCodes({
      sortCodes: [
        { key: 990, name: 'Financing', defaultIrsCode: null, ownerId: 'owner-a' },
        { key: 991, name: 'Special', defaultIrsCode: null, ownerId: 'owner-a', taxTreatment: null },
      ],
    });

    const [, values] = query.mock.calls[0];
    expect(values).toContain('NONTAXABLE_LINKAGE');
    expect(values).not.toContain('REGULAR_RATE_INCOME');
  });

  it('sets or clears the treatment on update only when asked to', async () => {
    const { provider, query } = createProvider([], 'owner-a');

    await provider.updateSortCode({ key: 930, setTaxTreatment: true, taxTreatment: 'RESERVES' });
    await provider.updateSortCode({ key: 931, setTaxTreatment: true, taxTreatment: null });
    await provider.updateSortCode({ key: 932, name: 'Renamed' });

    expect(query.mock.calls[0][1]).toEqual(expect.arrayContaining([true, 'RESERVES']));
    expect(query.mock.calls[1][1]).toEqual(expect.arrayContaining([true, null]));
    expect(query.mock.calls[2][1]).not.toContain(true);
  });
});
