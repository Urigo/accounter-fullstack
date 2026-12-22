import { describe, expect, it, vi } from 'vitest';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { TransactionsProvider } from '../transactions.provider.js';

function makeProvider() {
  let releaseWrite: (() => void) | undefined;
  const writeGate = () =>
    new Promise<void>(resolve => {
      releaseWrite = resolve;
    });

  const query = vi.fn(async (text: string) => {
    if (/^\s*(INSERT|UPDATE|DELETE)\b/i.test(text)) {
      await writeGate();
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  });
  const db = { query } as unknown as TenantAwareDBClient;
  return {
    provider: new TransactionsProvider(db),
    query,
    releaseWrite: () => releaseWrite?.(),
  };
}

async function waitForWrite(query: ReturnType<typeof vi.fn>): Promise<void> {
  await vi.waitFor(() => {
    expect(
      query.mock.calls.some(([text]) => /^\s*(INSERT|UPDATE|DELETE)\b/i.test(String(text))),
    ).toBe(true);
  });
}

describe('TransactionsProvider cache invalidation', () => {
  it('clears both loaders only after replaceTransactionsChargeId resolves', async () => {
    const { provider, query, releaseWrite } = makeProvider();
    const clearSpy = vi.spyOn(provider, 'clearCache');

    const pending = provider.replaceTransactionsChargeId({
      assertChargeID: 'charge-new',
      replaceChargeID: 'charge-old',
    } as never);
    await waitForWrite(query);
    expect(clearSpy).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(clearSpy).toHaveBeenCalledTimes(1);
  });

  it('clears both loaders only after updateTransactions resolves', async () => {
    const { provider, query, releaseWrite } = makeProvider();
    const clearSpy = vi.spyOn(provider, 'clearCache');

    const pending = provider.updateTransactions({
      transactionIds: ['tx-1'],
      chargeId: 'charge-1',
    } as never);
    await waitForWrite(query);
    expect(clearSpy).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(clearSpy).toHaveBeenCalledTimes(1);
  });
});
