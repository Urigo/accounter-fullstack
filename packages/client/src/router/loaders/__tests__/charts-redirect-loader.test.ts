import type { LoaderFunctionArgs } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { chartsRedirectLoader } from '../charts-redirect-loader.js';

/** Where a chart link leads; its filter is encoded by the old screen, then by the URL. */
async function target(param?: string, filter: object | string = {}): Promise<string | null> {
  const value = typeof filter === 'string' ? filter : encodeURIComponent(JSON.stringify(filter));
  const search = param ? `?${param}=${encodeURIComponent(value)}` : '';
  const response = await chartsRedirectLoader({
    params: {},
    request: new Request(`http://localhost/charts${search}`),
  } as unknown as LoaderFunctionArgs);
  expect(response.status).toBe(302);
  return response.headers.get('Location');
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 24, 12), toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

it('opens the default report for a link with no dates, or with ones it cannot read', async () => {
  expect(await target()).toBe('/reports/balance');
  expect(await target('ChargeMonthlyChartsFilters', '{not json')).toBe('/reports/balance');
  expect(
    await target('ChargeMonthlyChartsFilters', { fromDate: '2026-05-01', toDate: '2026-04-01' }),
  ).toBe('/reports/balance');
});

it('keeps the dates of the monthly income and expense chart and drops its currency', async () => {
  expect(
    await target('MonthlyIncomeExpenseChartFilters', {
      fromDate: '2025-01-01',
      toDate: '2025-06-30',
      currency: 'ILS',
    }),
  ).toBe('/reports/balance?from=2025-01-01&to=2025-06-30');
});

it('prefers the dates chosen on the main chart to the ones it opened with', async () => {
  const opened = { fromDate: '2023-01-01', toDate: '2026-10-05' };
  expect(await target('ChargeMonthlyChartsFilters', opened)).toBe(
    '/reports/balance?from=2023-01-01&to=2026-10-05',
  );
  expect(
    await target('ChargeMonthlyChartsFilters', {
      ...opened,
      fromAnyDate: '2024-01-01',
      toAnyDate: '2024-12-31',
    }),
  ).toBe('/reports/balance?from=2024-01-01&to=2024-12-31');
});
