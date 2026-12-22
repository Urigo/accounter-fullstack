import { describe, expect, it, vi } from 'vitest';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { LedgerProvider } from '../ledger.provider.js';

type Row = { id: string; charge_id: string; description: string };

function createProvider(rows: Row[]) {
  const query = vi.fn().mockResolvedValue({ rows, rowCount: rows.length });
  const adminContextProvider = {
    getVerifiedAdminContext: vi.fn().mockResolvedValue({ ownerId: 'owner-a' }),
  } as unknown as AdminContextProvider;
  const provider = new LedgerProvider({ query } as unknown as TenantAwareDBClient, adminContextProvider);
  return { provider, query };
}

const rows: Row[] = [
  { id: 'r1', charge_id: 'c2', description: 'c2 first' },
  { id: 'r2', charge_id: 'c1', description: 'c1 only' },
  { id: 'r3', charge_id: 'c2', description: 'c2 second' },
];

describe('LedgerProvider.getLedgerRecordsByChargesIdLoader', () => {
  it('answers each charge with its records in database order, and [] for none', async () => {
    const { provider, query } = createProvider(rows);
    const [c2, none, c1] = await Promise.all(
      ['c2', 'c-none', 'c1'].map(id => provider.getLedgerRecordsByChargesIdLoader.load(id)),
    );
    expect(c2.map(record => record.description)).toEqual(['c2 first', 'c2 second']);
    expect(none).toEqual([]);
    expect(c1.map(record => record.id)).toEqual(['r2']);
    expect(query).toHaveBeenCalledTimes(1);
  });
});

describe('LedgerProvider.getLedgerRecordsByIdLoader', () => {
  it('answers each id with its record in the order asked, and undefined for a missing one', async () => {
    const { provider } = createProvider(rows);
    const loaded = await Promise.all(
      ['r3', 'missing', 'r1'].map(id => provider.getLedgerRecordsByIdLoader.load(id)),
    );
    expect(loaded.map(record => record?.description)).toEqual(['c2 second', undefined, 'c2 first']);
  });
});
