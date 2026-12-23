import { describe, expect, it, vi } from 'vitest';
import { LedgerLockError } from '../../../../shared/errors.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import type { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { assertSourceChangeUnlocked } from '../source-data-lock.helper.js';

const OWNER_ID = '00000000-0000-0000-0000-0000000000b1';
const OTHER_OWNER_ID = '00000000-0000-0000-0000-0000000000b2';
const day = (date: string) => date as TimelessDateString;

function makeProvider({
  requestLock,
  ownerLocks = {},
}: {
  requestLock?: string;
  ownerLocks?: Record<string, string | undefined>;
}) {
  const provider = {
    getVerifiedAdminContext: vi.fn(async () => ({ ownerId: OWNER_ID, ledgerLock: requestLock })),
    adminContextByOwnerIdLoader: {
      load: vi.fn(async (ownerId: string) =>
        ownerId in ownerLocks ? { ownerId, ledgerLock: ownerLocks[ownerId] } : null,
      ),
    },
  };
  return provider as unknown as AdminContextProvider;
}

describe('assertSourceChangeUnlocked', () => {
  it('allows a change when the owner has no ledger lock', async () => {
    await expect(
      assertSourceChangeUnlocked({
        adminContextProvider: makeProvider({}),
        ownerId: OWNER_ID,
        dates: [day('2025-12-15')],
        description: 'document "1"',
      }),
    ).resolves.toBeUndefined();
  });

  it('allows a change dated after the lock', async () => {
    await expect(
      assertSourceChangeUnlocked({
        adminContextProvider: makeProvider({ requestLock: '2025-12-31' }),
        ownerId: OWNER_ID,
        dates: [day('2026-01-01'), null, undefined],
        description: 'document "1"',
      }),
    ).resolves.toBeUndefined();
  });

  it('refuses an existing date on or before the lock', async () => {
    await expect(
      assertSourceChangeUnlocked({
        adminContextProvider: makeProvider({ requestLock: '2025-12-31' }),
        ownerId: OWNER_ID,
        dates: [day('2025-12-31')],
        description: 'transaction "tx1"',
      }),
    ).rejects.toBeInstanceOf(LedgerLockError);
  });

  it('names the entity, the locked period and both the old and new dates', async () => {
    await expect(
      assertSourceChangeUnlocked({
        adminContextProvider: makeProvider({ requestLock: '2025-12-31' }),
        ownerId: OWNER_ID,
        dates: [day('2026-01-10'), day('2025-12-20')],
        description: 'document "A-1"',
      }),
    ).rejects.toThrow(
      /Cannot change document "A-1": it is dated in the locked period \(ledger locked until 2025-12-31\)/,
    );
  });

  it("uses the record owner's lock, not the request owner's", async () => {
    const adminContextProvider = makeProvider({
      requestLock: undefined,
      ownerLocks: { [OWNER_ID]: undefined, [OTHER_OWNER_ID]: '2025-12-31' },
    });

    await expect(
      assertSourceChangeUnlocked({
        adminContextProvider,
        ownerId: OTHER_OWNER_ID,
        dates: [day('2025-12-15')],
        description: 'transaction "tx2"',
      }),
    ).rejects.toBeInstanceOf(LedgerLockError);
    expect(adminContextProvider.adminContextByOwnerIdLoader.load).toHaveBeenCalledWith(
      OTHER_OWNER_ID,
    );
  });

  it('falls back to the request lock when the owner context is missing', async () => {
    await expect(
      assertSourceChangeUnlocked({
        adminContextProvider: makeProvider({ requestLock: '2025-12-31' }),
        ownerId: OTHER_OWNER_ID,
        dates: [day('2025-12-15')],
        description: 'transaction "tx3"',
      }),
    ).rejects.toBeInstanceOf(LedgerLockError);
  });

  it('allows the change again once the lock is moved back (reopened)', async () => {
    const adminContextProvider = makeProvider({ requestLock: '2025-11-30' });

    await expect(
      assertSourceChangeUnlocked({
        adminContextProvider,
        ownerId: OWNER_ID,
        dates: [day('2025-12-15')],
        description: 'transaction "tx1"',
      }),
    ).resolves.toBeUndefined();
  });
});
