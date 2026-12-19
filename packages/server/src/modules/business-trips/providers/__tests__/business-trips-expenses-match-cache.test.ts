import { describe, expect, it, vi } from 'vitest';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { BusinessTripExpensesTransactionsMatchProvider } from '../business-trips-expenses-transactions-match.provider.js';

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
    return {
      rows: [{ business_trip_transaction_id: 'exp-1', transaction_id: 'tx-1' }],
      rowCount: 1,
    };
  });
  const db = { query } as unknown as TenantAwareDBClient;
  const adminContextProvider = {
    getVerifiedAdminContext: vi.fn(async () => ({ ownerId: 'owner-1' })),
  } as unknown as AdminContextProvider;
  return {
    provider: new BusinessTripExpensesTransactionsMatchProvider(db, adminContextProvider),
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

describe('BusinessTripExpensesTransactionsMatchProvider cache invalidation', () => {
  it('insertBusinessTripExpenseMatch clears the expense and transaction loaders after the write', async () => {
    const { provider, query, releaseWrite } = makeProvider();
    const expenseClear = vi.spyOn(provider.getBusinessTripsExpenseMatchesByExpenseIdLoader, 'clear');
    const txClear = vi.spyOn(
      provider.getBusinessTripsExpenseMatchesByTransactionIdLoader,
      'clear',
    );

    const pending = provider.insertBusinessTripExpenseMatch({
      businessTripExpenseId: 'exp-1',
      transactionId: 'tx-1',
      amount: 100,
    } as never);
    await waitForWrite(query);
    expect(expenseClear).not.toHaveBeenCalled();
    expect(txClear).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(expenseClear).toHaveBeenCalledWith('exp-1');
    expect(txClear).toHaveBeenCalledWith('tx-1');
  });

  it('deleteBusinessTripExpenseMatch clears the expense and matched transaction loaders after the write', async () => {
    const { provider, query, releaseWrite } = makeProvider();
    const expenseClear = vi.spyOn(provider.getBusinessTripsExpenseMatchesByExpenseIdLoader, 'clear');
    const txClear = vi.spyOn(
      provider.getBusinessTripsExpenseMatchesByTransactionIdLoader,
      'clear',
    );

    const pending = provider.deleteBusinessTripExpenseMatch({
      businessTripExpenseId: 'exp-1',
    } as never);
    await waitForWrite(query);
    expect(expenseClear).not.toHaveBeenCalled();
    expect(txClear).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(expenseClear).toHaveBeenCalledWith('exp-1');
    expect(txClear).toHaveBeenCalledWith('tx-1');
  });

  it('deleteSpecificBusinessTripExpenseMatch clears both loaders after the write', async () => {
    const { provider, query, releaseWrite } = makeProvider();
    const expenseClear = vi.spyOn(provider.getBusinessTripsExpenseMatchesByExpenseIdLoader, 'clear');
    const txClear = vi.spyOn(
      provider.getBusinessTripsExpenseMatchesByTransactionIdLoader,
      'clear',
    );

    const pending = provider.deleteSpecificBusinessTripExpenseMatch({
      businessTripExpenseId: 'exp-1',
      transactionId: 'tx-1',
    } as never);
    await waitForWrite(query);
    expect(expenseClear).not.toHaveBeenCalled();
    expect(txClear).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(expenseClear).toHaveBeenCalledWith('exp-1');
    expect(txClear).toHaveBeenCalledWith('tx-1');
  });
});
