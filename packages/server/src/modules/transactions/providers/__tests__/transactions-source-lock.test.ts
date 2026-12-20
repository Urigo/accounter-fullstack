import { describe, expect, it, vi } from 'vitest';
import { LedgerLockError } from '../../../../shared/errors.js';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import { TransactionsProvider } from '../transactions.provider.js';

const OWNER_ID = '00000000-0000-0000-0000-0000000000b1';
const OTHER_OWNER_ID = '00000000-0000-0000-0000-0000000000b2';
const TX_ID = '00000000-0000-4000-8000-0000000000a1';

type StoredTransaction = {
  id: string;
  owner_id: string;
  event_date: string;
  debit_date: string | null;
  debit_date_override: string | null;
  charge_id: string | null;
};

const transaction = (overrides: Partial<StoredTransaction> = {}): StoredTransaction => ({
  id: TX_ID,
  owner_id: OWNER_ID,
  event_date: '2025-12-15',
  debit_date: '2025-12-15',
  debit_date_override: null,
  charge_id: null,
  ...overrides,
});

function makeProvider({
  transactions,
  ledgerLock,
  ownerLocks,
}: {
  transactions: StoredTransaction[];
  ledgerLock?: string;
  ownerLocks?: Record<string, string | undefined>;
}) {
  const query = vi.fn(async (text: string) => {
    if (/^\s*SELECT/i.test(text) && text.includes('FROM accounter_schema.transactions')) {
      return { rows: transactions, rowCount: transactions.length };
    }
    return { rows: [], rowCount: 0 };
  });
  const locks = ownerLocks ?? { [OWNER_ID]: ledgerLock };
  const adminContextProvider = {
    getVerifiedAdminContext: vi.fn(async () => ({ ownerId: OWNER_ID, ledgerLock })),
    adminContextByOwnerIdLoader: {
      load: vi.fn(async (ownerId: string) => ({ ownerId, ledgerLock: locks[ownerId] })),
    },
  } as unknown as AdminContextProvider;
  return {
    provider: new TransactionsProvider(
      { query } as unknown as TenantAwareDBClient,
      adminContextProvider,
    ),
    query,
  };
}

const updates = (query: ReturnType<typeof vi.fn>) =>
  query.mock.calls.filter(([text]) => /\bUPDATE\b/i.test(String(text)));

describe('TransactionsProvider — ledger lock on source data', () => {
  it('refuses updating a transaction dated in the locked period', async () => {
    const { provider, query } = makeProvider({
      transactions: [transaction()],
      ledgerLock: '2025-12-31',
    });

    await expect(
      provider.updateTransactions({ transactionIds: [TX_ID], businessId: 'business-1' }),
    ).rejects.toBeInstanceOf(LedgerLockError);
    expect(updates(query)).toHaveLength(0);
  });

  it('refuses updating when the existing debit date is in the locked period', async () => {
    const { provider, query } = makeProvider({
      transactions: [
        transaction({
          event_date: '2026-01-15',
          debit_date: '2025-12-31',
        }),
      ],
      ledgerLock: '2025-12-31',
    });

    await expect(
      provider.updateTransactions({ transactionIds: [TX_ID], businessId: 'business-1' }),
    ).rejects.toBeInstanceOf(LedgerLockError);
    expect(updates(query)).toHaveLength(0);
  });

  it('refuses moving an open transaction into the locked period', async () => {
    const { provider, query } = makeProvider({
      transactions: [
        transaction({
          event_date: '2026-01-15',
          debit_date: '2026-01-15',
        }),
      ],
      ledgerLock: '2025-12-31',
    });

    await expect(
      provider.updateTransactions({
        transactionIds: [TX_ID],
        debitDate: '2025-12-20' as never,
      }),
    ).rejects.toBeInstanceOf(LedgerLockError);
    expect(updates(query)).toHaveLength(0);
  });

  it("uses the transaction owner's lock, not the request owner's", async () => {
    const { provider, query } = makeProvider({
      transactions: [transaction({ owner_id: OTHER_OWNER_ID })],
      ledgerLock: undefined,
      ownerLocks: { [OWNER_ID]: undefined, [OTHER_OWNER_ID]: '2025-12-31' },
    });

    await expect(
      provider.updateTransactions({ transactionIds: [TX_ID], businessId: 'business-1' }),
    ).rejects.toBeInstanceOf(LedgerLockError);
    expect(updates(query)).toHaveLength(0);
  });

  it('allows updating a transaction in the open period', async () => {
    const { provider, query } = makeProvider({
      transactions: [
        transaction({
          event_date: '2026-01-15',
          debit_date: '2026-01-15',
        }),
      ],
      ledgerLock: '2025-12-31',
    });

    await provider.updateTransactions({ transactionIds: [TX_ID], businessId: 'business-1' });

    expect(updates(query)).toHaveLength(1);
  });

  it('allows the change again once the ledger is reopened', async () => {
    const { provider, query } = makeProvider({
      transactions: [transaction()],
      ledgerLock: '2025-11-30',
    });

    await provider.updateTransactions({ transactionIds: [TX_ID], businessId: 'business-1' });

    expect(updates(query)).toHaveLength(1);
  });
});
