import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerMessage } from '../../shared/ws-protocol.js';
import { AccountsGate, type GateResult } from '../accounts-gate.js';
import { UploadError } from '../graphql/upload-error.js';
import { BlockedError } from '../scrape-runner.js';

const MISSING = [
  {
    businessId: 'biz',
    accounts: [
      {
        type: 'BANK_ACCOUNT' as const,
        number: '111',
        bankNumber: 10,
        branchNumber: 800,
        currencies: ['ILS'],
        suggestedName: 'Leumi 111',
        reason: 'NOT_SET_UP' as const,
      },
    ],
  },
];

const clear: GateResult = { unknown: [], ignored: ['999'], missing: [] };

let emitted: ServerMessage[];
const emit = (msg: ServerMessage) => emitted.push(msg);

/** Lets the gate's pending promise callbacks run. */
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

beforeEach(() => {
  emitted = [];
});

afterEach(() => {
  vi.useRealTimers();
});

describe('AccountsGate', () => {
  it('lets a task through at once when nothing needs the user', async () => {
    const gate = new AccountsGate();
    const result = await gate.check({
      sourceId: 's',
      sourceType: 'leumi',
      emit,
      evaluate: async () => clear,
    });

    expect(result).toEqual(clear);
    expect(emitted).toEqual([]);
    expect(gate.hasPending('s')).toBe(false);
  });

  it('pauses, then resolves when a check finds everything dealt with', async () => {
    const gate = new AccountsGate();
    const evaluate = vi
      .fn<() => Promise<GateResult>>()
      .mockResolvedValueOnce({ unknown: ['111'], ignored: [], missing: MISSING })
      .mockResolvedValueOnce(clear);
    const check = gate.check({ sourceId: 's', sourceType: 'leumi', emit, evaluate });
    await flush();

    expect(emitted).toEqual([
      {
        type: 'task-accounts-pending',
        sourceId: 's',
        unknownAccounts: ['111'],
        missingAccounts: MISSING,
      },
    ]);
    expect(gate.hasPending('s')).toBe(true);

    gate.recheck('s');
    await expect(check).resolves.toEqual(clear);
    expect(emitted.at(-1)).toEqual({ type: 'task-accounts-resolved', sourceId: 's' });
    expect(gate.hasPending('s')).toBe(false);
  });

  it('asks again with what is left, without a second check running alongside', async () => {
    const gate = new AccountsGate();
    let release = () => {};
    const evaluate = vi
      .fn<() => Promise<GateResult>>()
      .mockResolvedValueOnce({ unknown: ['111', '222'], ignored: [], missing: [] })
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            release = () => resolve({ unknown: ['222'], ignored: [], missing: [] });
          }),
      );
    void gate.check({ sourceId: 's', sourceType: 'leumi', emit, evaluate }).catch(() => {});
    await flush();

    gate.recheck('s');
    gate.recheck('s'); // a double click while the first check runs
    release();
    await flush();

    expect(evaluate).toHaveBeenCalledTimes(2);
    expect(emitted.at(-1)).toEqual({
      type: 'task-accounts-pending',
      sourceId: 's',
      unknownAccounts: ['222'],
    });
    gate.cancelAll();
  });

  it('does not pause a task that reaches it after cancelAll, as when the window closed', async () => {
    const gate = new AccountsGate();
    gate.cancelAll();
    const error = await gate
      .check({
        sourceId: 's',
        sourceType: 'poalim',
        emit,
        evaluate: async () => ({ unknown: ['1-2'], ignored: [], missing: [] }),
      })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(BlockedError);
    expect(gate.hasPending('s')).toBe(false);
    expect(emitted.map(m => m.type)).toEqual(['task-blocked']);

    // Nothing to ask the user: the task still goes on.
    await expect(
      gate.check({ sourceId: 't', sourceType: 'poalim', emit, evaluate: async () => clear }),
    ).resolves.toEqual(clear);
  });

  it('does not pause a task whose first check was running when cancelAll came', async () => {
    const gate = new AccountsGate();
    let finish!: (result: GateResult) => void;
    const check = gate.check({
      sourceId: 's',
      sourceType: 'leumi',
      emit,
      evaluate: () => new Promise<GateResult>(resolve => (finish = resolve)),
    });
    gate.cancelAll();
    finish({ unknown: [], ignored: [], missing: MISSING });

    const error = await check.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UploadError);
    expect(gate.hasPending('s')).toBe(false);
  });

  it('ends blocked when cancelled with accounts still to approve', async () => {
    const gate = new AccountsGate();
    const check = gate.check({
      sourceId: 's',
      sourceType: 'otsar-hahayal',
      emit,
      evaluate: async () => ({ unknown: ['1-2'], ignored: [], missing: MISSING }),
    });
    await flush();
    gate.cancel('s');

    const error = await check.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BlockedError);
    expect((error as BlockedError).blockedAccounts).toEqual(['1-2']);
    expect(emitted.at(-1)).toEqual({
      type: 'task-blocked',
      sourceId: 's',
      sourceType: 'otsar-hahayal',
      unknownAccounts: ['1-2'],
    });
  });

  it('fails with the missing accounts when cancelled with only those left', async () => {
    const gate = new AccountsGate();
    const check = gate.check({
      sourceId: 's',
      sourceType: 'leumi',
      emit,
      evaluate: async () => ({ unknown: [], ignored: [], missing: MISSING }),
    });
    await flush();
    gate.cancel('s');

    const error = await check.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UploadError);
    expect((error as UploadError).missingAccounts).toEqual(MISSING);
    expect(emitted.some(m => m.type === 'task-blocked')).toBe(false);
  });

  it('gives up by itself after the timeout', async () => {
    vi.useFakeTimers();
    const gate = new AccountsGate();
    const check = gate.check({
      sourceId: 's',
      sourceType: 'leumi',
      emit,
      evaluate: async () => ({ unknown: ['111'], ignored: [], missing: [] }),
      timeoutMs: 1000,
    });
    const outcome = check.catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(1000);

    expect(await outcome).toBeInstanceOf(BlockedError);
    expect(gate.hasPending('s')).toBe(false);
  });

  it('fails the task when a check itself fails', async () => {
    const gate = new AccountsGate();
    const evaluate = vi
      .fn<() => Promise<GateResult>>()
      .mockResolvedValueOnce({ unknown: ['111'], ignored: [], missing: [] })
      .mockRejectedValueOnce(new Error('vault closed'));
    const check = gate.check({ sourceId: 's', sourceType: 'leumi', emit, evaluate });
    await flush();
    gate.recheck('s');

    await expect(check).rejects.toThrow('vault closed');
    expect(gate.hasPending('s')).toBe(false);
  });

  it('ignores a recheck or cancel for a task that is not paused', () => {
    const gate = new AccountsGate();
    expect(() => {
      gate.recheck('nope');
      gate.cancel('nope');
    }).not.toThrow();
  });
});
