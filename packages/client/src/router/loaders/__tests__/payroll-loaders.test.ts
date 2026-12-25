import type { LoaderFunctionArgs } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { salariesVariables } from '../../../components/salaries/salaries-filter.js';
import auditQuery from '../../../relay/__generated__/AuditPayrollQuery.graphql.js';
import myPayrollQuery from '../../../relay/__generated__/MyPayrollQuery.graphql.js';
import payrollRunQuery from '../../../relay/__generated__/PayrollRunQuery.graphql.js';
import pensionsQuery from '../../../relay/__generated__/PensionsQuery.graphql.js';
import salariesQuery from '../../../relay/__generated__/SalariesQuery.graphql.js';
import workerQuery from '../../../relay/__generated__/WorkerQuery.graphql.js';
import workersQuery from '../../../relay/__generated__/WorkersQuery.graphql.js';
import { encodeFilters } from '../../routes.js';
import {
  myPayrollLoader,
  payrollAuditLoader,
  payrollMonthLoader,
  pensionsLoader,
  salariesLoader,
  workerLoader,
  workersLoader,
} from '../payroll-loaders.js';

const { canSendMock, prefetchMock } = vi.hoisted(() => ({
  canSendMock: vi.fn<() => Promise<boolean>>(),
  prefetchMock: vi.fn<(...args: unknown[]) => void>(),
}));

vi.mock('../../../relay/section-query.js', () => ({ prefetchSectionQuery: prefetchMock }));
vi.mock('../../../providers/urql.js', () => ({ canSendAuthenticatedRequests: canSendMock }));

const args = (path: string, params: Record<string, string> = {}): LoaderFunctionArgs =>
  ({ params, request: new Request(`http://localhost${path}`) }) as unknown as LoaderFunctionArgs;

/** What a loader sent, once its code is in. */
async function sent(result: null): Promise<unknown[] | undefined> {
  expect(result).toBeNull();
  await vi.waitFor(() => expect(prefetchMock).toHaveBeenCalledTimes(1));
  return prefetchMock.mock.calls[0];
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 24, 12), toFake: ['Date'] });
  canSendMock.mockReset().mockResolvedValue(true);
  prefetchMock.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('payroll loaders', () => {
  it('start what the lists ask for', async () => {
    expect(await sent(workersLoader())).toEqual([workersQuery, {}]);
    prefetchMock.mockReset();
    expect(await sent(myPayrollLoader())).toEqual([myPayrollQuery, {}]);
  });

  it('start the worker of the path, with two years of month inputs', async () => {
    expect(await sent(workerLoader(args('/workers/w1?tab=terms', { workerId: 'w1' })))).toEqual([
      workerQuery,
      { id: 'w1', inputsFrom: '2024-12' },
    ]);
  });

  it('start the month of the path, or the previous one', async () => {
    expect(await sent(payrollMonthLoader(args('/payroll/2026-03', { month: '2026-03' })))).toEqual([
      payrollRunQuery,
      { month: '2026-03' },
    ]);
    prefetchMock.mockReset();
    expect(await sent(payrollMonthLoader(args('/payroll')))).toEqual([
      payrollRunQuery,
      { month: '2026-11' },
    ]);
  });

  it('start the audit of the last twelve months, or of those in the address', async () => {
    expect(await sent(payrollAuditLoader(args('/payroll/audit')))).toEqual([
      auditQuery,
      { fromMonth: '2025-12', toMonth: '2026-11' },
    ]);
    prefetchMock.mockReset();
    expect(
      await sent(payrollAuditLoader(args('/payroll/audit?from=2026-01&to=2026-02'))),
    ).toEqual([auditQuery, { fromMonth: '2026-01', toMonth: '2026-02' }]);
  });

  it('start the pensions of the year in the address, or this one', async () => {
    expect(await sent(pensionsLoader(args('/pensions?year=2025')))).toEqual([
      pensionsQuery,
      { year: 2025 },
    ]);
    prefetchMock.mockReset();
    expect(await sent(pensionsLoader(args('/pensions?year=soon')))).toEqual([
      pensionsQuery,
      { year: 2026 },
    ]);
  });

  it('start the salaries of the filter, or of this year so far', async () => {
    expect(await sent(salariesLoader(args('/salaries')))).toEqual([
      salariesQuery,
      { fromDate: '2026-01-01', toDate: '2026-12-31', employeeIDs: undefined },
    ]);
    prefetchMock.mockReset();
    const filter = { fromDate: '2025-01-01', toDate: '2025-02-28', employeeIDs: ['w1'] };
    const search = new URLSearchParams({ salariesFilters: encodeFilters(filter) ?? '' });
    expect(await sent(salariesLoader(args(`/salaries?${search}`)))).toEqual([
      salariesQuery,
      salariesVariables(filter),
    ]);
    expect(salariesVariables(filter)).toEqual(filter);
  });

  it('send nothing without a session', async () => {
    canSendMock.mockResolvedValue(false);
    workersLoader();
    payrollAuditLoader(args('/payroll/audit'));
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(prefetchMock).not.toHaveBeenCalled();
  });
});
