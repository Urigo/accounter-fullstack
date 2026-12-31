import { describe, expect, it, vi } from 'vitest';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { DocumentsProvider } from '../documents.provider.js';

type Row = { id: string; charge_id: string | null; serial_number: string };

function createProvider(rows: Row[]) {
  const query = vi.fn().mockResolvedValue({ rows, rowCount: rows.length });
  const provider = new DocumentsProvider(
    { query } as unknown as TenantAwareDBClient,
    {} as AdminContextProvider,
  );
  return { provider, query };
}

const rows: Row[] = [
  { id: 'd1', charge_id: 'c1', serial_number: '1' },
  { id: 'd2', charge_id: 'c2', serial_number: '2' },
  { id: 'd3', charge_id: 'c1', serial_number: '3' },
];

describe('DocumentsProvider.getDocumentsByChargeIdLoader', () => {
  it('answers each charge with its documents in database order, and [] for none', async () => {
    const { provider, query } = createProvider(rows);
    const [c1, none, c2] = await Promise.all(
      ['c1', 'c-none', 'c2'].map(id => provider.getDocumentsByChargeIdLoader.load(id)),
    );
    expect(c1.map(doc => doc.id)).toEqual(['d1', 'd3']);
    expect(none).toEqual([]);
    expect(c2.map(doc => doc.id)).toEqual(['d2']);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('primes the by-id loader with every document it read, so an id load needs no query', async () => {
    const { provider, query } = createProvider(rows);
    await provider.getDocumentsByChargeIdLoader.load('c1');
    const d2 = await provider.getDocumentsByIdLoader.load('d2');
    expect(d2?.serial_number).toBe('2');
    expect(query).toHaveBeenCalledTimes(1);
  });
});
