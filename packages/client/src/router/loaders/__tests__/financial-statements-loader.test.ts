import type { LoaderFunctionArgs } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveStatementsYear } from '../../../components/screens/reports/financial-statements/years.js';
import query from '../../../relay/__generated__/FinancialStatementsQuery.graphql.js';
import { financialStatementsLoader } from '../financial-statements-loader.js';

const { canSendMock, prefetchMock } = vi.hoisted(() => ({
  canSendMock: vi.fn<() => Promise<boolean>>(),
  prefetchMock: vi.fn<(...args: unknown[]) => void>(),
}));

vi.mock('../../../relay/section-query.js', () => ({ prefetchSectionQuery: prefetchMock }));
vi.mock('../../../providers/urql.js', () => ({ canSendAuthenticatedRequests: canSendMock }));

const runLoader = (search = '') =>
  financialStatementsLoader({
    params: {},
    request: new Request(`http://localhost/reports/financial-statements${search}`),
  } as unknown as LoaderFunctionArgs);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 24, 12), toFake: ['Date'] });
  canSendMock.mockReset().mockResolvedValue(true);
  prefetchMock.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('financialStatementsLoader', () => {
  it("starts the screen's query for the year in the address, without waiting for it", async () => {
    expect(runLoader('?year=2024')).toBeNull();
    await vi.waitFor(() => expect(prefetchMock).toHaveBeenCalledTimes(1));
    expect(prefetchMock).toHaveBeenCalledWith(query, { year: 2024 });
  });

  it('falls back to the previous year, as the screen does', async () => {
    for (const search of ['', '?year=soon', '?year=1066']) {
      prefetchMock.mockReset();
      runLoader(search);
      await vi.waitFor(() => expect(prefetchMock).toHaveBeenCalledTimes(1));
      expect(prefetchMock).toHaveBeenCalledWith(query, { year: 2025 });
      // the screen resolves the year the same way, so it joins this request
      expect(resolveStatementsYear(new URLSearchParams(search).get('year'))).toBe(2025);
    }
  });

  it('sends nothing without a session', async () => {
    canSendMock.mockResolvedValue(false);
    runLoader('?year=2024');
    await vi.waitFor(() => expect(canSendMock).toHaveBeenCalled());
    await Promise.resolve();
    expect(prefetchMock).not.toHaveBeenCalled();
  });
});
