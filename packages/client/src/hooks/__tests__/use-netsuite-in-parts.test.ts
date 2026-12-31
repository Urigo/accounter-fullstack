// @vitest-environment happy-dom

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { getRequest } from 'relay-runtime';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MutationNode } from '../../relay/use-mutation.js';
import {
  monthsOf,
  useImportNetSuiteExpenses,
  useResendNetSuiteDocument,
  useSendExcessToNetSuite,
  useSendExpensesToNetSuite,
} from '../use-netsuite-expenses.js';
import { usePostNetSuitePaymentBatch } from '../use-netsuite-payments.js';

type Answer = { data?: object; error?: Error };

const { toastMock, server } = vi.hoisted(() => ({
  toastMock: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
    loading: vi.fn(),
    dismiss: vi.fn(),
  },
  server: vi.fn<(field: string, variables: Record<string, unknown>) => Answer>(),
}));

vi.mock('sonner', () => ({ toast: toastMock }));
vi.mock('../../relay/use-mutation.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useMutation: (mutation: MutationNode<never>) => {
    const [field] = getRequest(mutation).operation.selections;
    const name = 'name' in field ? String(field.name) : '';
    return [
      { fetching: false },
      async (variables: Record<string, unknown>) => server(name, variables),
    ];
  },
}));
vi.mock('../../helpers/mutation-dedupe.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  claimMutationCall: () => () => {},
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/** Calls what a hook gives, as a component would, and returns what that resolved to */
async function call<THook, TResult>(
  useHook: () => THook,
  run: (hook: THook) => Promise<TResult>,
): Promise<TResult> {
  let current: THook | undefined;
  function Harness(): null {
    current = useHook();
    return null;
  }
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(React.createElement(Harness)));
  let result: TResult | undefined;
  await act(async () => {
    result = await run(current!);
  });
  await act(async () => root.unmount());
  return result as TResult;
}

/** What the notification said while it worked, without the first call of each part */
const progress = () =>
  toastMock.loading.mock.calls.flatMap(([, options]) => options.description ?? []);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('telling NetSuite that a batch was paid', () => {
  const item = (id: number, state: 'waits' | 'paid' | 'refused') => ({
    id: String(id),
    paymentUrl: state === 'paid' ? 'https://example.com' : null,
    error: state === 'refused' ? 'The period is closed.' : null,
  });
  const batch = (...states: Array<'waits' | 'paid' | 'refused'>): Answer => ({
    data: {
      postNetSuitePaymentBatch: {
        id: 'batch',
        name: 'masav-may',
        items: states.map((state, index) => item(index, state)),
      },
    },
  });
  const post = () => call(usePostNetSuitePaymentBatch, hook => hook.postNetSuitePaymentBatch('batch'));

  it('goes on until nothing waits, and says how far it is', async () => {
    server
      .mockReturnValueOnce(batch('paid', 'paid', 'waits', 'waits', 'waits'))
      .mockReturnValueOnce(batch('paid', 'paid', 'paid', 'paid', 'waits'))
      .mockReturnValueOnce(batch('paid', 'paid', 'paid', 'paid', 'paid'));
    expect(await post()).toBe(true);
    expect(server).toHaveBeenCalledTimes(3);
    expect(progress()).toEqual(['2 of 5 are there', '4 of 5 are there']);
    expect(toastMock.success).toHaveBeenCalledTimes(1);
    expect(toastMock.success).toHaveBeenCalledWith('Success', {
      id: 'postNetSuitePaymentBatch-batch',
      description: 'NetSuite has all the payments of masav-may',
    });
  });

  it('says at the end what was refused, and does not try that again by itself', async () => {
    server
      .mockReturnValueOnce(batch('refused', 'paid', 'waits'))
      .mockReturnValueOnce(batch('refused', 'paid', 'paid'));
    expect(await post()).toBe(true);
    expect(server).toHaveBeenCalledTimes(2);
    expect(toastMock.warning).toHaveBeenCalledWith(
      'NetSuite took only some of the payments',
      expect.objectContaining({ description: 'The period is closed.' }),
    );
  });

  it('stops when a part does nothing, or fails', async () => {
    server.mockReturnValue(batch('paid', 'waits'));
    expect(await post()).toBe(true);
    expect(server).toHaveBeenCalledTimes(2);
    server.mockReset().mockReturnValueOnce({ error: new Error('No connection') });
    expect(await post()).toBe(false);
    expect(server).toHaveBeenCalledTimes(1);
    expect(toastMock.error).toHaveBeenCalledTimes(1);
  });
});

describe('sending expenses', () => {
  const document = (id: string, syncState: string, error: string | null = null) => ({
    id,
    number: null,
    syncState,
    error,
  });

  it('sends one by one what the first call left waiting, in the same notification', async () => {
    server.mockImplementation((field, { id }) => ({
      data: {
        [field]:
          field === 'sendExpensesToNetSuite'
            ? [
                document('a', 'SYNCED'),
                document('b', 'PENDING'),
                document('c', 'PENDING'),
                document('d', 'PENDING'),
              ]
            : document(String(id), id === 'c' ? 'FAILED' : 'SYNCED', id === 'c' ? 'No date' : null),
      },
    }));
    const isDone = await call(useSendExpensesToNetSuite, hook =>
      hook.sendExpensesToNetSuite({ expenseIds: ['1', '2', '3', '4'], date: null }),
    );
    expect(isDone).toBe(true);
    expect(server.mock.calls.map(([field, { id }]) => [field, id])).toEqual([
      ['sendExpensesToNetSuite', undefined],
      ['resendNetSuiteDocument', 'b'],
      ['resendNetSuiteDocument', 'c'],
      ['resendNetSuiteDocument', 'd'],
    ]);
    expect(progress()[0]).toBe('1 of 4 are there');
    expect(toastMock.warning).toHaveBeenCalledWith(
      'NetSuite took only some of them',
      expect.objectContaining({ id: 'sendExpensesToNetSuite', description: 'No date' }),
    );
    expect(new Set(toastMock.loading.mock.calls.map(([, { id }]) => id))).toEqual(
      new Set(['sendExpensesToNetSuite']),
    );
  });

  it('does not say that something is there while somebody else still sends it', async () => {
    server.mockImplementation((field, { id }) => ({
      data: {
        [field]:
          field === 'sendExpensesToNetSuite'
            ? [document('a', 'SYNCED'), document('b', 'PENDING'), document('c', 'PENDING')]
            : document(String(id), id === 'b' ? 'PENDING' : 'SYNCED'),
      },
    }));
    await call(useSendExpensesToNetSuite, hook =>
      hook.sendExpensesToNetSuite({ expenseIds: ['1', '2', '3'], date: null }),
    );
    // each was tried once, and the one that somebody else sends is not counted
    expect(server).toHaveBeenCalledTimes(3);
    expect(new Set(progress())).toEqual(new Set(['1 of 3 are there']));
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(toastMock.warning).toHaveBeenCalledWith(
      'Not all of them are in NetSuite yet',
      expect.objectContaining({ id: 'sendExpensesToNetSuite' }),
    );

    toastMock.warning.mockClear();
    await call(useResendNetSuiteDocument, hook => hook.resendNetSuiteDocument('b'));
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(toastMock.warning).toHaveBeenCalledWith(
      'It is not in NetSuite yet',
      expect.objectContaining({ id: 'resendNetSuiteDocument-b' }),
    );
  });

  it('leaves the error of a request that failed in sight', async () => {
    server.mockImplementation(field =>
      field === 'sendExcessExpensesToNetSuite'
        ? { data: { [field]: [document('a', 'PENDING')] } }
        : { error: new Error('No connection') },
    );
    const isDone = await call(useSendExcessToNetSuite, hook => hook.sendExcessToNetSuite('trip'));
    expect(isDone).toBe(false);
    expect(toastMock.error).toHaveBeenCalledTimes(1);
    expect(toastMock.success).not.toHaveBeenCalled();
  });

  it('says so when a trip has nothing to send', async () => {
    server.mockImplementation(field => ({ data: { [field]: [] } }));
    await call(useSendExcessToNetSuite, hook => hook.sendExcessToNetSuite('trip'));
    expect(toastMock.info).toHaveBeenCalledWith(
      'Nothing to send',
      expect.objectContaining({ id: 'sendExcess-trip' }),
    );
    expect(toastMock.success).not.toHaveBeenCalled();
  });
});

describe('bringing expenses in', () => {
  const line = (id: string) => ({ id });
  const part = (expensesCreated: number, trips: string[], skipped: string[]) => ({
    id: `import-${expensesCreated}`,
    businessTripIds: trips,
    businessTripsCreated: trips.length,
    employeesCreated: 0,
    expensesCreated,
    companyCostsCreated: 1,
    skippedLines: skipped.map(line),
  });

  it('cuts a range at the end of each month', () => {
    expect(monthsOf({ fromDate: '2026-11-10', toDate: '2027-02-03' })).toEqual([
      { fromDate: '2026-11-10', toDate: '2026-11-30' },
      { fromDate: '2026-12-01', toDate: '2026-12-31' },
      { fromDate: '2027-01-01', toDate: '2027-01-31' },
      { fromDate: '2027-02-01', toDate: '2027-02-03' },
    ]);
    expect(monthsOf({ fromDate: '2028-02-29', toDate: '2028-02-29' })).toEqual([
      { fromDate: '2028-02-29', toDate: '2028-02-29' },
    ]);
    expect(monthsOf({ fromDate: '2026-12-02', toDate: '2026-12-01' })).toEqual([]);
  });

  it('brings in a month at a time, and adds up what came', async () => {
    server
      .mockReturnValueOnce({ data: { importNetSuiteExpenses: part(2, ['a'], ['x']) } })
      .mockReturnValueOnce({ data: { importNetSuiteExpenses: part(3, ['a', 'b'], []) } });
    const all = await call(useImportNetSuiteExpenses, hook =>
      hook.importNetSuiteExpenses({ fromDate: '2026-11-10', toDate: '2026-12-15' }),
    );
    expect(all).toMatchObject({
      businessTripIds: ['a', 'b'],
      expensesCreated: 5,
      companyCostsCreated: 2,
      skippedLines: [{ id: 'x' }],
    });
    expect(toastMock.loading.mock.calls.map(([title]) => title)).toEqual([
      'Bringing expenses from NetSuite: November 2026',
      'Bringing expenses from NetSuite: December 2026',
    ]);
    expect(toastMock.success).toHaveBeenCalledTimes(1);
  });

  it('stops at a month that fails', async () => {
    server
      .mockReturnValueOnce({ data: { importNetSuiteExpenses: part(2, [], []) } })
      .mockReturnValueOnce({ error: new Error('No connection') });
    const all = await call(useImportNetSuiteExpenses, hook =>
      hook.importNetSuiteExpenses({ fromDate: '2026-10-01', toDate: '2026-12-31' }),
    );
    expect(all).toBeNull();
    expect(server).toHaveBeenCalledTimes(2);
    expect(toastMock.success).not.toHaveBeenCalled();
  });
});
