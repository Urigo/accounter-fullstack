import type { GraphQLResolveInfo } from 'graphql';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { getActingUserId } from '../../../auth/helpers/acting-user.helper.js';
import { assertChargesReadyToLock } from '../../helpers/ledger-lock-preconditions.helper.js';
import { ledgerResolvers } from '../ledger.resolver.js';

vi.mock('../../helpers/ledger-lock-preconditions.helper.js', () => ({
  assertChargesReadyToLock: vi.fn(),
}));
vi.mock('../../../auth/helpers/acting-user.helper.js', () => ({
  getActingUserId: vi.fn(async () => '00000000-0000-0000-0000-0000000000aa'),
}));

const OWNER_ID = '00000000-0000-0000-0000-0000000000b1';
const INFO = {} as GraphQLResolveInfo;
const day = (date: string) => date as TimelessDateString;

type LockLedger = (
  parent: unknown,
  args: { date: TimelessDateString },
  context: GraphQLModules.ModuleContext,
  info: GraphQLResolveInfo,
) => Promise<boolean>;

const lockLedgerRecords = (
  ledgerResolvers.Mutation as unknown as { lockLedgerRecords: LockLedger }
).lockLedgerRecords;

function makeContext(ledgerLock: TimelessDateString | null) {
  const moveLedgerLock = vi.fn(async () => true);
  const getVerifiedAdminContext = vi.fn(async () => ({ ownerId: OWNER_ID, ledgerLock }));
  const adminContextProvider = { getVerifiedAdminContext, moveLedgerLock };
  const providers = new Map<unknown, unknown>([[AdminContextProvider, adminContextProvider]]);
  return {
    moveLedgerLock,
    context: {
      injector: { get: (token: unknown) => providers.get(token) },
    } as unknown as GraphQLModules.ModuleContext,
  };
}

describe('lockLedgerRecords preconditions', () => {
  beforeEach(() => {
    vi.mocked(assertChargesReadyToLock).mockReset();
    vi.mocked(assertChargesReadyToLock).mockResolvedValue(undefined);
    vi.mocked(getActingUserId).mockClear();
  });

  it('checks the period before moving the lock and refuses when charges are not ready', async () => {
    const { context, moveLedgerLock } = makeContext(null);
    const refusal = new Error('charges are not ready');
    vi.mocked(assertChargesReadyToLock).mockRejectedValue(refusal);

    await expect(lockLedgerRecords({}, { date: day('2025-12-31') }, context, INFO)).rejects.toBe(
      refusal,
    );
    expect(assertChargesReadyToLock).toHaveBeenCalledWith({
      date: '2025-12-31',
      ownerId: OWNER_ID,
      ledgerLock: null,
      context,
      info: INFO,
    });
    expect(moveLedgerLock).not.toHaveBeenCalled();
  });

  it('moves the lock once the charges are ready', async () => {
    const { context, moveLedgerLock } = makeContext(null);

    await expect(
      lockLedgerRecords({}, { date: day('2025-12-31') }, context, INFO),
    ).resolves.toBe(true);
    expect(assertChargesReadyToLock).toHaveBeenCalledTimes(1);
    expect(moveLedgerLock).toHaveBeenCalledWith({
      action: 'LOCK',
      date: '2025-12-31',
      userId: '00000000-0000-0000-0000-0000000000aa',
    });
    expect(vi.mocked(assertChargesReadyToLock).mock.invocationCallOrder[0]).toBeLessThan(
      moveLedgerLock.mock.invocationCallOrder[0]!,
    );
  });

  it('validates again when moving an existing lock forward', async () => {
    const { context, moveLedgerLock } = makeContext(day('2024-12-31'));

    await lockLedgerRecords({}, { date: day('2025-12-31') }, context, INFO);

    expect(assertChargesReadyToLock).toHaveBeenCalledWith(
      expect.objectContaining({ date: '2025-12-31', ledgerLock: '2024-12-31' }),
    );
    expect(moveLedgerLock).toHaveBeenCalledTimes(1);
  });

  it('does not revalidate a no-op lock to the current date', async () => {
    const { context, moveLedgerLock } = makeContext(day('2025-12-31'));

    await lockLedgerRecords({}, { date: day('2025-12-31') }, context, INFO);

    expect(assertChargesReadyToLock).not.toHaveBeenCalled();
    expect(moveLedgerLock).toHaveBeenCalledTimes(1);
  });

  it('leaves a backward move to moveLedgerLock to refuse', async () => {
    const { context, moveLedgerLock } = makeContext(day('2025-12-31'));

    await lockLedgerRecords({}, { date: day('2024-12-31') }, context, INFO);

    expect(assertChargesReadyToLock).not.toHaveBeenCalled();
    expect(moveLedgerLock).toHaveBeenCalledTimes(1);
  });
});
