import { describe, expect, it, vi } from 'vitest';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuditLogsProvider } from '../../../common/providers/audit-logs.provider.js';
import { ClassificationHistoryProvider } from '../../../financial-entities/providers/classification-history.provider.js';
import { SortCodesProvider } from '../sort-codes.provider.js';

type SortCodeRow = {
  key: number;
  name: string;
  default_irs_code: number | null;
  owner_id: string;
  tax_treatment?: string | null;
};

/**
 * `rows` is what every statement answers with, so an update finds its stored sort code in it. The
 * lock check and the audit entry are covered against a real database in
 * `__tests__/sort-code-lock.integration.test.ts`.
 */
function createProvider(rows: SortCodeRow[] = [], ownerId = 'owner-a') {
  const query = vi.fn().mockResolvedValue({ rows, rowCount: rows.length });
  const db = {
    query,
    transaction: (fn: (client: { query: typeof query }) => Promise<unknown>) => fn({ query }),
  } as unknown as TenantAwareDBClient;

  const getVerifiedAdminContext = vi.fn().mockResolvedValue({ ownerId });
  const adminContextProvider = {
    getVerifiedAdminContext,
    getLedgerLockForUpdate: vi.fn().mockResolvedValue(null),
  } as unknown as AdminContextProvider;
  const auditLogsProvider = { log: vi.fn() } as unknown as AuditLogsProvider;

  return {
    provider: new SortCodesProvider(
      db,
      adminContextProvider,
      auditLogsProvider,
      new ClassificationHistoryProvider(db),
    ),
    db,
    query,
    getVerifiedAdminContext,
  };
}

/** The values of the `UPDATE` statements sent, in order. */
function updateCalls(query: ReturnType<typeof vi.fn>): unknown[][] {
  return query.mock.calls
    .filter(([text]) => String(text).includes('UPDATE accounter_schema.sort_codes'))
    .map(([, values]) => values as unknown[]);
}

const STORED: SortCodeRow = { key: 100, name: 'Old', default_irs_code: null, owner_id: 'owner-a' };

describe('SortCodesProvider.updateSortCode', () => {
  it('injects the context ownerId into the update query values (regression for #3787)', async () => {
    const { provider, query, getVerifiedAdminContext } = createProvider([STORED], 'owner-a');

    await provider.updateSortCode({ key: 100, name: 'New Name', defaultIrsCode: undefined });

    expect(getVerifiedAdminContext).toHaveBeenCalledTimes(1);
    const updates = updateCalls(query);
    expect(updates).toHaveLength(1);
    // The WHERE clause is scoped by both key and owner_id; the ownerId must be supplied.
    expect(updates[0]).toContain('owner-a');
  });

  it('forwards key, name and defaultIrsCode to the update query', async () => {
    const { provider, query } = createProvider([STORED], 'owner-a');

    await provider.updateSortCode({ key: 100, name: 'New Name', defaultIrsCode: 42 });

    const [values] = updateCalls(query);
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
    const callsAfterUpdate = query.mock.calls.length;

    // cache was cleared, so the next read re-queries
    await provider.getAllSortCodes();
    expect(query).toHaveBeenCalledTimes(callsAfterUpdate + 1);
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
    const { provider, query } = createProvider([STORED], 'owner-a');

    await provider.updateSortCode({ key: 930, setTaxTreatment: true, taxTreatment: 'RESERVES' });
    await provider.updateSortCode({ key: 931, setTaxTreatment: true, taxTreatment: null });
    await provider.updateSortCode({ key: 932, name: 'Renamed' });

    const updates = updateCalls(query);
    expect(updates[0]).toEqual(expect.arrayContaining([true, 'RESERVES']));
    expect(updates[1]).toEqual(expect.arrayContaining([true, null]));
    expect(updates[2]).not.toContain(true);
  });
});
