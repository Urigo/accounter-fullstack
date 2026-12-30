import { describe, expect, it, vi } from 'vitest';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { ChargesAuthorizationProvider } from '../charges-authorization.provider.js';
import { ChargesProvider } from '../charges.provider.js';

type Row = { id: string; transaction_id: string | null; user_description: string };

function createProvider(rows: Row[]) {
  const query = vi.fn().mockResolvedValue({ rows, rowCount: rows.length });
  const provider = new ChargesProvider(
    { query } as unknown as TenantAwareDBClient,
    {} as ChargesAuthorizationProvider,
  );
  return { provider, query };
}

describe('ChargesProvider.getChargeByIdLoader', () => {
  it('answers each id with its charge in the order asked, and undefined for a missing one', async () => {
    const { provider, query } = createProvider([
      { id: 'b', transaction_id: null, user_description: 'second' },
      { id: 'a', transaction_id: null, user_description: 'first' },
    ]);
    const loaded = await Promise.all(
      ['a', 'missing', 'b'].map(id => provider.getChargeByIdLoader.load(id)),
    );
    expect(loaded.map(charge => charge?.user_description)).toEqual(['first', undefined, 'second']);
    expect(query).toHaveBeenCalledTimes(1);
  });
});
