import { LedgerLockError } from '../../../shared/errors.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { isLedgerDateLocked } from './ledger-lock-date.helper.js';

type AdminContextSource = Pick<
  AdminContextProvider,
  'getVerifiedAdminContext' | 'adminContextByOwnerIdLoader'
>;

async function getOwnerLedgerLock(
  adminContextProvider: AdminContextSource,
  ownerId?: string | null,
): Promise<TimelessDateString | undefined> {
  if (ownerId) {
    const ownerContext = await adminContextProvider.adminContextByOwnerIdLoader.load(ownerId);
    if (ownerContext) {
      return ownerContext.ledgerLock;
    }
  }
  const { ledgerLock } = await adminContextProvider.getVerifiedAdminContext();
  return ledgerLock;
}

/**
 * Source-data half of the ledger lock (#5742, bug 4): a document or transaction dated on or before
 * the owner's ledger lock is an input to the locked period's VAT report and 1214, so editing,
 * deleting or re-dating it (old or new date falls in the locked period) is refused with
 * `LedgerLockError`. Reopening the ledger (moving the lock date back) allows the change again.
 */
export async function assertSourceChangeUnlocked({
  adminContextProvider,
  ownerId,
  dates,
  description,
}: {
  adminContextProvider: AdminContextSource;
  ownerId?: string | null;
  dates: readonly (TimelessDateString | null | void)[];
  description: string;
}): Promise<void> {
  const ledgerLock = await getOwnerLedgerLock(adminContextProvider, ownerId);
  if (!isLedgerDateLocked(ledgerLock, ...dates.map(date => date ?? null))) {
    return;
  }
  throw new LedgerLockError(
    `Cannot change ${description}: it is dated in the locked period (ledger locked until ${ledgerLock})`,
  );
}
