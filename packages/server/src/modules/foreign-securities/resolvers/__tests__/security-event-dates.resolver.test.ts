import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { securityExecutionEventDate } from '../../helpers/security-event-date.helper.js';
import { SecurityEventDatesProvider } from '../../providers/security-event-dates.provider.js';
import type { SecurityEventDateProto } from '../../types.js';
import { securityEventDatesResolvers } from '../security-event-dates.resolver.js';

/* Correcting an execution's event date around the ledger lock. Ids and dates are made up. */

const OWNER_ID = '00000000-0000-0000-0000-0000000000a1';
const EXECUTION_ID = '00000000-0000-0000-0000-0000000000e1';
const LOCK = '2025-06-30' as TimelessDateString;

type Override = { eventDate: TimelessDateString; note: string } | undefined;

const setOverride = vi.fn(async (params: { eventDate: TimelessDateString; note: string }) => params);
const clearOverride = vi.fn(async () => undefined);

function injectorWith(params: {
  tradeDate: string;
  override?: Override;
  ownerId?: string;
  ledgerLock?: TimelessDateString;
}): Injector {
  const execution = {
    id: EXECUTION_ID,
    owner_id: params.ownerId ?? OWNER_ID,
    trade_type: 'קניה',
    payment_type: null,
    trade_date: params.tradeDate as TimelessDateString,
    value_date: params.tradeDate as TimelessDateString,
    payment_date: null,
  };
  return {
    get: (token: unknown) => {
      if (token === AdminContextProvider) {
        return {
          getVerifiedAdminContext: async () => ({
            ownerId: OWNER_ID,
            ledgerLock: 'ledgerLock' in params ? params.ledgerLock : LOCK,
          }),
        };
      }
      if (token === SecurityEventDatesProvider) {
        return {
          getExecutionDates: async () => execution,
          getEventDate: async (row: typeof execution) =>
            securityExecutionEventDate(row, params.override),
          setOverride,
          clearOverride,
        };
      }
      throw new Error(`Unexpected provider token: ${String(token)}`);
    },
  } as unknown as Injector;
}

const resolvers = securityEventDatesResolvers as unknown as {
  Mutation: {
    setSecurityExecutionEventDate: (
      parent: unknown,
      args: { executionId: string; eventDate: TimelessDateString; note: string },
      context: { injector: Injector },
    ) => Promise<SecurityEventDateProto>;
    clearSecurityExecutionEventDate: (
      parent: unknown,
      args: { executionId: string },
      context: { injector: Injector },
    ) => Promise<SecurityEventDateProto>;
  };
  SecurityEventDate: {
    isLocked: (
      eventDate: SecurityEventDateProto,
      args: unknown,
      context: { injector: Injector },
    ) => Promise<boolean>;
  };
};

const set = (injector: Injector, eventDate: string) =>
  resolvers.Mutation.setSecurityExecutionEventDate(
    {},
    { executionId: EXECUTION_ID, eventDate: eventDate as TimelessDateString, note: 'checked' },
    { injector },
  );
const clear = (injector: Injector) =>
  resolvers.Mutation.clearSecurityExecutionEventDate(
    {},
    { executionId: EXECUTION_ID },
    { injector },
  );

describe('security event date mutations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('corrects an execution after the lock to a date after it', async () => {
    const result = await set(injectorWith({ tradeDate: '2025-07-03' }), '2025-07-02');

    expect(setOverride).toHaveBeenCalledWith({
      executionId: EXECUTION_ID,
      eventDate: '2025-07-02',
      note: 'checked',
    });
    expect(result).toMatchObject({ date: '2025-07-02', source: 'OVERRIDE' });
  });

  it('refuses an execution traded in the locked period', async () => {
    await expect(set(injectorWith({ tradeDate: LOCK }), '2025-07-02')).rejects.toThrow(
      /locked period/,
    );
    expect(setOverride).not.toHaveBeenCalled();
  });

  it('refuses a new date in the locked period', async () => {
    await expect(set(injectorWith({ tradeDate: '2025-07-03' }), LOCK)).rejects.toThrow(
      /locked period/,
    );
    expect(setOverride).not.toHaveBeenCalled();
  });

  it('refuses to clear a correction that put the execution in the locked period', async () => {
    const injector = injectorWith({
      tradeDate: '2025-07-03',
      override: { eventDate: '2025-06-29' as TimelessDateString, note: 'traded before' },
    });

    await expect(clear(injector)).rejects.toThrow(/locked period/);
    expect(clearOverride).not.toHaveBeenCalled();
  });

  it('clears a correction after the lock', async () => {
    const injector = injectorWith({
      tradeDate: '2025-07-03',
      override: { eventDate: '2025-07-02' as TimelessDateString, note: 'traded before' },
    });

    await expect(clear(injector)).resolves.toMatchObject({
      date: '2025-07-03',
      source: 'TRADE_DATE',
    });
    expect(clearOverride).toHaveBeenCalledWith(EXECUTION_ID);
  });

  it('allows any date without a ledger lock', async () => {
    await expect(
      set(injectorWith({ tradeDate: '2020-01-01', ledgerLock: undefined }), '2020-01-02'),
    ).resolves.toMatchObject({ date: '2020-01-02' });
  });

  it('refuses an execution of another business', async () => {
    await expect(
      set(injectorWith({ tradeDate: '2025-07-03', ownerId: 'someone-else' }), '2025-07-02'),
    ).rejects.toThrow(/not a securities execution of this business/);
  });
});

describe('SecurityEventDate.isLocked', () => {
  const eventDate = (tradeDate: string, date: string) =>
    ({
      executionId: EXECUTION_ID,
      tradeDate: tradeDate as TimelessDateString,
      date: date as TimelessDateString,
      source: 'TRADE_DATE',
    }) as SecurityEventDateProto;
  const isLocked = (value: SecurityEventDateProto) =>
    resolvers.SecurityEventDate.isLocked(value, {}, { injector: injectorWith({ tradeDate: '' }) });

  it('is true when the trade date or the event date is on or before the lock', async () => {
    await expect(isLocked(eventDate(LOCK, '2025-07-02'))).resolves.toBe(true);
    await expect(isLocked(eventDate('2025-07-03', LOCK))).resolves.toBe(true);
  });

  it('is false when both are after the lock', async () => {
    await expect(isLocked(eventDate('2025-07-03', '2025-07-02'))).resolves.toBe(false);
  });
});
