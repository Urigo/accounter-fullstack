import type { LoaderFunctionArgs } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  balancePeriodLabel,
  balanceReportHref,
  balanceReportVariables,
  filterConditions,
  narrowReport,
  partialPeriodDates,
  readBalanceReportFilter,
} from '../../../components/screens/reports/balance-report/utils.js';
import query from '../../../relay/__generated__/BalanceReportQuery.graphql.js';
import { balanceReportLoader } from '../balance-report-loader.js';

const { canSendMock, prefetchMock, readContextMock, rememberedMock } = vi.hoisted(() => ({
  canSendMock: vi.fn<() => Promise<boolean>>(),
  prefetchMock: vi.fn<(...args: unknown[]) => void>(),
  readContextMock: vi.fn<() => Promise<unknown>>(),
  rememberedMock: vi.fn<() => unknown>(),
}));

vi.mock('../../../relay/section-query.js', () => ({ prefetchSectionQuery: prefetchMock }));
vi.mock('../root-loader.js', () => ({
  readLoaderUserContext: readContextMock,
  rememberedUserContext: rememberedMock,
}));
vi.mock('../../../providers/urql.js', () => ({ canSendAuthenticatedRequests: canSendMock }));

const runLoader = (search = '') =>
  balanceReportLoader({
    params: {},
    request: new Request(`http://localhost/reports/balance${search}`),
  } as unknown as LoaderFunctionArgs);

/** An old link, as the old screen wrote it: encoded by the screen, then by the URL. */
const legacy = (filter: object) =>
  `?balanceReportFilters=${encodeURIComponent(encodeURIComponent(JSON.stringify(filter)))}`;
const read = (search: string) => readBalanceReportFilter(new URLSearchParams(search));

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 24, 12), toFake: ['Date'] });
  canSendMock.mockReset().mockResolvedValue(true);
  prefetchMock.mockReset();
  readContextMock.mockReset().mockResolvedValue({
    adminBusinessId: 'owner-1',
    financialAccountsBusinessesIds: ['bank-1', 'bank-2'],
  });
  rememberedMock.mockReset().mockReturnValue(null);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('balanceReportLoader', () => {
  it("starts the last 12 months of the user's admin business", async () => {
    runLoader();
    await vi.waitFor(() => expect(prefetchMock).toHaveBeenCalledTimes(1));
    expect(prefetchMock).toHaveBeenCalledWith(query, {
      filters: {
        ownerId: 'owner-1',
        fromDate: '2026-01-01',
        toDate: '2026-12-24',
        period: 'MONTHLY',
      },
    });
  });

  it('needs no user context for a business named in the address', async () => {
    runLoader('?business=business-2&from=2025-01-01&to=2025-12-31&period=semi-annually&tags=a,b');
    await vi.waitFor(() => expect(prefetchMock).toHaveBeenCalledTimes(1));
    expect(prefetchMock.mock.calls[0]?.[1]).toEqual({
      filters: {
        ownerId: 'business-2',
        fromDate: '2025-01-01',
        toDate: '2025-12-31',
        period: 'SEMI_ANNUALLY',
        includedTags: ['a', 'b'],
      },
    });
    expect(readContextMock).not.toHaveBeenCalled();
  });

  it('redirects an old link, and leaves its default own accounts out', async () => {
    const response = await runLoader(
      legacy({
        ownerId: 'owner-1',
        fromDate: '2025-02-01',
        toDate: '2025-12-31',
        period: 'Bi-monthly',
        filterFinancialAccounts: true,
        financialAccountsBusinesses: ['bank-2', 'bank-1'],
        includedTags: [],
        excludedAccounts: ['account-1', 'account-2'],
      }),
    );
    expect(response?.headers.get('Location')).toBe(
      '/reports/balance?from=2025-02-01&to=2025-12-31&period=bi-monthly&notAccounts=account-1,account-2',
    );
    expect(prefetchMock).not.toHaveBeenCalled();
  });

  it('keeps own accounts an old link chose by hand, and another business', async () => {
    const response = await runLoader(
      legacy({
        ownerId: 'business-2',
        fromDate: '2026-01-01',
        toDate: '2026-12-24',
        filterFinancialAccounts: true,
        financialAccountsBusinesses: ['bank-1'],
      }),
    );
    expect(response?.headers.get('Location')).toBe(
      '/reports/balance?business=business-2&ownAccounts=bank-1',
    );
  });

  it('opens the default report from a broken old link', async () => {
    const response = await runLoader('?balanceReportFilters=%7Bbroken');
    expect(response?.headers.get('Location')).toBe('/reports/balance');
  });
});

describe('the balance report’s address', () => {
  it('holds only what differs from the default, and reads back the same', () => {
    expect(balanceReportHref(read(''))).toBe('/reports/balance');
    const search =
      'business=b&from=2024-01-01&to=2024-06-30&period=quarterly&ownTransfers=show&counterparties=x,y&notTags=t';
    expect(balanceReportHref(read(search), '2024-Q1')).toBe(
      `/reports/balance?${search}&open=2024-Q1`,
    );
  });

  it('falls back to the default for dates and periods that make no sense', () => {
    expect(read('from=2026-13-01&to=x&period=weekly')).toEqual(read(''));
    expect(read('from=2027-01-01&to=2026-01-31')).toMatchObject({
      fromDate: '2026-01-01',
      toDate: '2026-01-31',
    });
  });

  it('keeps an empty list of own accounts apart from the default one', () => {
    expect(read('ownAccounts=').internalBusinessIds).toEqual([]);
    expect(read('').internalBusinessIds).toBeUndefined();
  });

  it('says in words what the filter leaves out, by name once the names are known', () => {
    const labels = (search: string, names?: Map<string, string>) =>
      filterConditions(read(search), names).map(({ label }) => label);
    expect(labels('')).toEqual([]);
    const search = 'ownTransfers=show&notAccounts=a&tags=t,u&notTags=v';
    expect(labels(search)).toEqual([
      'Counting transfers between own accounts',
      'Without 1 account',
      'Only 2 tags',
    ]);
    const names = new Map([
      ['a', 'Main'],
      ['t', 'Office'],
      ['u', 'Travel'],
    ]);
    expect(labels(search, names).slice(1)).toEqual(['Without Main', 'Only Office, Travel']);
    expect(labels('tags=t,u,w', new Map([...names, ['w', 'Food']]))).toEqual(['Only 3 tags']);
  });

  it('takes off one condition and keeps the others', () => {
    const conditions = filterConditions(read('from=2025-05-01&notAccounts=a&tags=t'));
    expect(conditions.map(({ without }) => balanceReportHref(without))).toEqual([
      expect.stringMatching(/from=2025-05-01.*tags=t$/),
      expect.stringMatching(/from=2025-05-01.*notAccounts=a$/),
    ]);
  });

  it('narrows the report to one counterparty or tag, or leaves it out', () => {
    const narrowed = (search: string, ...args: Parameters<typeof narrowReport> extends [unknown, ...infer R] ? R : never) => {
      const { includedCounterparties, excludedCounterparties, includedTags, excludedTags } =
        narrowReport(read(search), ...args);
      return { includedCounterparties, excludedCounterparties, includedTags, excludedTags };
    };
    const none = {
      includedCounterparties: [],
      excludedCounterparties: [],
      includedTags: [],
      excludedTags: [],
    };
    expect(
      narrowed('notCounterparties=x&tags=t', { by: 'counterparty', id: 'a', mode: 'only' }),
    ).toEqual({ ...none, includedCounterparties: ['a'], includedTags: ['t'] });
    expect(narrowed('notTags=t', { by: 'tag', id: 'u', mode: 'without' })).toEqual({
      ...none,
      excludedTags: ['t', 'u'],
    });
    // One of several that were asked for by name: the others stay.
    expect(
      narrowed('counterparties=a,b', { by: 'counterparty', id: 'a', mode: 'without' }),
    ).toEqual({ ...none, includedCounterparties: ['b'] });
  });

  it('keeps the daily bank balance in the address, and out of what is counted', () => {
    const filter = read('balances=daily');
    expect(filter.dailyBankBalance).toBe(true);
    expect(balanceReportHref(filter)).toBe('/reports/balance?balances=daily');
    expect(balanceReportVariables(filter, 'me')).toEqual(balanceReportVariables(read(''), 'me'));
  });

  it('keeps the comparison in the address, outside what the server is asked', () => {
    const filter = read('compare=year-before');
    expect(filter.compareYearBefore).toBe(true);
    expect(balanceReportHref(filter)).toBe('/reports/balance?compare=year-before');
    expect(Object.keys(balanceReportVariables(filter, 'me').filters)).not.toContain(
      'compareYearBefore',
    );
  });
});

describe('period names', () => {
  it('names a period by its length', () => {
    expect(balancePeriodLabel('2026-07', 'MONTHLY', 'long')).toBe('July 2026');
    expect(balancePeriodLabel('2026-07', 'BI_MONTHLY')).toBe('Jul – Aug 2026');
    expect(balancePeriodLabel('2026-Q3', 'QUARTERLY')).toBe('Q3 2026');
    expect(balancePeriodLabel('2026', 'ANNUALLY')).toBe('2026');
  });

  it('gives the dates of a period only when it is cut short', () => {
    const dates = (fromDate: string, toDate: string, length: 'MONTHLY' | 'QUARTERLY') =>
      partialPeriodDates({ key: '', fromDate, toDate }, length);
    expect(dates('2024-02-01', '2024-02-29', 'MONTHLY')).toBeNull();
    expect(dates('2026-10-01', '2026-12-31', 'QUARTERLY')).toBeNull();
    expect(dates('2026-10-01', '2026-12-24', 'QUARTERLY')).toBe('01/10/26 – 24/12/26');
    expect(dates('2026-11-01', '2026-12-31', 'QUARTERLY')).toBe('01/11/26 – 31/12/26');
  });
});
