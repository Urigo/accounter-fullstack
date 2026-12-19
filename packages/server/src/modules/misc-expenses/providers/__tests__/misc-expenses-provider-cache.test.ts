import { describe, expect, it, vi } from 'vitest';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { MiscExpensesProvider } from '../misc-expenses.provider.js';

type ExpenseRow = {
  id: string;
  charge_id: string;
  creditor_id?: string | null;
  debtor_id?: string | null;
  amount?: number;
};

function makeProvider(options: {
  expenses: ExpenseRow[];
  applyWrite?: (text: string, params: unknown[], expenses: ExpenseRow[]) => void;
  returnRows?: (text: string, params: unknown[]) => unknown[];
}) {
  const expenses = options.expenses.map(expense => ({ ...expense }));
  let releaseWrite: (() => void) | undefined;
  const writeGate = () =>
    new Promise<void>(resolve => {
      releaseWrite = resolve;
    });

  const query = vi.fn(async (text: string, params: unknown[] = []) => {
    if (/^\s*(INSERT|UPDATE|DELETE)\b/i.test(text)) {
      await writeGate();
      options.applyWrite?.(text, params, expenses);
      const rows = options.returnRows?.(text, params) ?? [];
      return { rows, rowCount: rows.length };
    }
    if (text.includes('accounter_schema.misc_expenses')) {
      return { rows: expenses.map(expense => ({ ...expense })), rowCount: expenses.length };
    }
    return { rows: [], rowCount: 0 };
  });
  const db = { query } as unknown as TenantAwareDBClient;
  const adminContextProvider = {
    getVerifiedAdminContext: vi.fn(async () => ({ ownerId: 'owner-1' })),
  } as unknown as AdminContextProvider;

  return {
    provider: new MiscExpensesProvider(db, adminContextProvider),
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

describe('MiscExpensesProvider cache invalidation', () => {
  it('does not keep a charge read made during insertExpense after the write resolves', async () => {
    const inserted: ExpenseRow = { id: 'exp-1', charge_id: 'charge-1', creditor_id: 'cred-1' };
    const { provider, query, releaseWrite } = makeProvider({
      expenses: [],
      applyWrite: (_text, _params, expenses) => {
        expenses.push({ ...inserted });
      },
      returnRows: () => [inserted],
    });
    const loader = provider.getExpensesByChargeIdLoader;
    await expect(loader.load('charge-1')).resolves.toEqual([]);

    const pending = provider.insertExpense({
      chargeId: 'charge-1',
      creditorId: 'cred-1',
      amount: 50,
    } as never);
    await waitForWrite(query);
    await expect(loader.load('charge-1')).resolves.toEqual([]);

    releaseWrite();
    await pending;

    await expect(loader.load('charge-1')).resolves.toEqual([
      expect.objectContaining({ id: 'exp-1', charge_id: 'charge-1' }),
    ]);
  });

  it('clears both the old and the new charge after updateExpense moves the expense', async () => {
    const updated: ExpenseRow = {
      id: 'exp-1',
      charge_id: 'charge-new',
      creditor_id: 'cred-new',
    };
    const { provider, query, releaseWrite } = makeProvider({
      expenses: [{ id: 'exp-1', charge_id: 'charge-old', creditor_id: 'cred-old' }],
      applyWrite: (_text, _params, expenses) => {
        expenses[0] = { ...updated };
      },
      returnRows: () => [updated],
    });
    const loader = provider.getExpensesByChargeIdLoader;
    await expect(loader.load('charge-new')).resolves.toEqual([]);

    const pending = provider.updateExpense({
      miscExpenseId: 'exp-1',
      chargeId: 'charge-new',
      creditorId: 'cred-new',
    } as never);
    await waitForWrite(query);
    await expect(loader.load('charge-new')).resolves.toEqual([]);

    releaseWrite();
    await pending;

    await expect(loader.load('charge-new')).resolves.toEqual([
      expect.objectContaining({ id: 'exp-1', charge_id: 'charge-new' }),
    ]);
  });

  it('does not serve a deleted expense from the charge loader', async () => {
    const existing: ExpenseRow = { id: 'exp-1', charge_id: 'charge-1', creditor_id: 'cred-1' };
    const { provider, query, releaseWrite } = makeProvider({
      expenses: [existing],
      applyWrite: (_text, _params, expenses) => {
        expenses.splice(0, expenses.length);
      },
      returnRows: () => [{ id: 'exp-1' }],
    });
    const loader = provider.getExpensesByChargeIdLoader;
    await expect(loader.load('charge-1')).resolves.toEqual([
      expect.objectContaining({ id: 'exp-1' }),
    ]);

    const pending = provider.deleteMiscExpense({ id: 'exp-1' } as never);
    await waitForWrite(query);
    await loader.load('charge-1');

    releaseWrite();
    await pending;

    await expect(loader.load('charge-1')).resolves.toEqual([]);
  });

  it('replaceMiscExpensesChargeId invalidates both charges after the write resolves', async () => {
    const { provider, query, releaseWrite } = makeProvider({ expenses: [] });
    const invalidateSpy = vi.spyOn(provider, 'invalidateByChargeId');

    const pending = provider.replaceMiscExpensesChargeId({
      assertChargeID: 'charge-new',
      replaceChargeID: 'charge-old',
    } as never);
    await waitForWrite(query);
    expect(invalidateSpy).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(invalidateSpy.mock.calls.map(([id]) => id)).toEqual(['charge-new', 'charge-old']);
  });

  it('insertExpenses invalidates every affected charge after the write resolves', async () => {
    const { provider, query, releaseWrite } = makeProvider({ expenses: [] });
    const invalidateSpy = vi.spyOn(provider, 'invalidateByChargeId');

    const pending = provider.insertExpenses({
      miscExpenses: [
        { chargeId: 'charge-1', ownerId: 'owner-1' },
        { chargeId: 'charge-2', ownerId: 'owner-1' },
        { chargeId: 'charge-1', ownerId: 'owner-1' },
      ],
    } as never);
    await waitForWrite(query);
    expect(invalidateSpy).not.toHaveBeenCalled();

    releaseWrite();
    await pending;
    expect(invalidateSpy.mock.calls.map(([id]) => id)).toEqual(['charge-1', 'charge-2']);
  });
});
