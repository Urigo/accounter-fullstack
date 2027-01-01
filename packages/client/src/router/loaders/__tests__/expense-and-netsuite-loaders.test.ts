import type { LoaderFunctionArgs } from 'react-router';
import type { ConcreteRequest } from 'relay-runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as businessTripLoaders from '../business-trip-loaders.js';
import * as expensesLoaders from '../employee-expenses-loaders.js';
import * as netSuiteLoaders from '../netsuite-loaders.js';

const { prefetchMock } = vi.hoisted(() => ({
  prefetchMock: vi.fn<(query: ConcreteRequest, variables: Record<string, unknown>) => void>(),
}));

vi.mock('../../../relay/section-query.js', () => ({ prefetchSectionQuery: prefetchMock }));
vi.mock('../../../providers/urql.js', () => ({ canSendAuthenticatedRequests: () => true }));

const args = (path: string, params: Record<string, string> = {}): LoaderFunctionArgs =>
  ({ params, request: new Request(`http://localhost${path}`) }) as unknown as LoaderFunctionArgs;

/** What a loader sent, once its code is in: the variables by the name of the query */
async function sent(result: null, queries = 1): Promise<Record<string, unknown>> {
  expect(result).toBeNull();
  await vi.waitFor(() => expect(prefetchMock).toHaveBeenCalledTimes(queries));
  const calls = prefetchMock.mock.calls.splice(0);
  for (const [{ params }, variables] of calls) {
    // the server refuses a query that lacks one of these, and the compiler does not notice
    const required = [...(params.text ?? '').matchAll(/\$(\w+): [\w[\]!]+!(?=[\n),])/g)];
    expect(variables, params.name).toMatchObject(
      Object.fromEntries(required.map(([, name]) => [name, expect.anything()])),
    );
  }
  return Object.fromEntries(calls.map(([{ params }, variables]) => [params.name, variables]));
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 24, 12), toFake: ['Date'] });
  prefetchMock.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the loaders of the NetSuite screens', () => {
  it('start what is owed today, or by the days in the address, with the batches', async () => {
    const { netSuitePaymentsLoader } = netSuiteLoaders;
    expect(await sent(netSuitePaymentsLoader(args('/netsuite/payments')), 2)).toEqual({
      NetsuitePaymentsQuery: { dueBy: '2026-12-24', payOn: '2026-12-24' },
      NetsuitePaymentsBatchesQuery: {},
    });
    expect(
      await sent(netSuitePaymentsLoader(args('/netsuite/payments?due=2026-12-31&pay=2027-01-05')), 2),
    ).toMatchObject({ NetsuitePaymentsQuery: { dueBy: '2026-12-31', payOn: '2027-01-05' } });
  });

  it('start the travel report of the dates in the address', async () => {
    const report = netSuiteLoaders.netSuiteTravelReportLoader(
      args('/netsuite/travel-report?from=2026-01-01&to=2026-06-30'),
    );
    expect(await sent(report)).toMatchObject({
      NetsuiteTravelReportQuery: { fromDate: '2026-01-01', toDate: '2026-06-30' },
    });
  });

  it('start the lists', async () => {
    expect(
      Object.keys(await sent(netSuiteLoaders.netSuiteDocumentsLoader(args('/netsuite')))),
    ).toEqual(['NetsuiteDocumentsQuery']);
    expect(await sent(netSuiteLoaders.netSuiteSettingsLoader())).toEqual({
      NetsuiteSettingsQuery: {},
    });
    expect(await sent(netSuiteLoaders.netSuiteBankFeedLoader())).toEqual({
      NetsuiteBankFeedQuery: {},
    });
  });
});

describe('the loaders of the expense screens', () => {
  it('start the list, with what its filters offer', async () => {
    expect(Object.keys(await sent(expensesLoaders.expensesLoader(args('/expenses')), 2))).toEqual([
      'ExpensesQuery',
      'ExpensesOptionsQuery',
    ]);
    expect(await sent(expensesLoaders.myExpensesLoader())).toEqual({ MyExpensesQuery: {} });
    expect(await sent(expensesLoaders.expenseSettingsLoader())).toEqual({
      ExpenseSettingsQuery: {},
    });
  });

  it('start the trip that the report of a traveller is about', async () => {
    const report = businessTripLoaders.travellerReportLoader(
      args('/business-trips/t1/travellers/a1', { businessTripId: 't1', attendeeId: 'a1' }),
    );
    expect(await sent(report)).toEqual({ TravellerReportQuery: { businessTripId: 't1' } });
  });
});
