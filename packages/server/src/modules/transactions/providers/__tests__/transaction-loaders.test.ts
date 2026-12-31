import { describe, expect, it, vi } from 'vitest';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { TransactionsProvider } from '../transactions.provider.js';

type Row = { id: string; charge_id: string | null; amount: string };

// Rows come back from the database in its own order, not the order of the keys.
const rows: Row[] = [
  { id: 't3', charge_id: 'c2', amount: '30' },
  { id: 't1', charge_id: 'c1', amount: '10' },
  { id: 't2', charge_id: 'c1', amount: '20' },
];

function createProvider(result: Row[] = rows) {
  const query = vi.fn().mockResolvedValue({ rows: result, rowCount: result.length });
  const provider = new TransactionsProvider({ query } as unknown as TenantAwareDBClient);
  return { provider, query };
}

describe('TransactionsProvider.transactionByIdLoader', () => {
  it('answers each id with its transaction, in the order asked, from one query', async () => {
    const { provider, query } = createProvider();
    const loaded = await Promise.all(
      ['t1', 't3', 't2'].map(id => provider.transactionByIdLoader.load(id)),
    );
    expect(loaded.map(t => (t as Row).amount)).toEqual(['10', '30', '20']);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('rejects the load of an id the database does not have, and only that one', async () => {
    const { provider } = createProvider();
    const [found, missing] = await Promise.allSettled([
      provider.transactionByIdLoader.load('t1'),
      provider.transactionByIdLoader.load('nope'),
    ]);
    expect(found.status).toBe('fulfilled');
    expect(missing).toMatchObject({
      status: 'rejected',
      reason: new Error('Transaction ID="nope" not found'),
    });
  });
});

describe('TransactionsProvider.transactionsByChargeIDLoader', () => {
  it('answers each charge with its transactions in database order, and [] for none', async () => {
    const { provider, query } = createProvider();
    const [c1, none, c2] = await Promise.all(
      ['c1', 'c-none', 'c2'].map(id => provider.transactionsByChargeIDLoader.load(id)),
    );
    expect(c1.map(t => t.id)).toEqual(['t1', 't2']);
    expect(none).toEqual([]);
    expect(c2.map(t => t.id)).toEqual(['t3']);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('primes the by-id loader, so a later id load needs no query', async () => {
    const { provider, query } = createProvider();
    await provider.transactionsByChargeIDLoader.load('c1');
    const t2 = await provider.transactionByIdLoader.load('t2');
    expect((t2 as Row).amount).toBe('20');
    expect(query).toHaveBeenCalledTimes(1);
  });
});
