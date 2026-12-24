import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserContext, type UserInfo } from '../../providers/user-context.js';
import {
  FALLBACK_MIN_YEAR,
  getBusinessYearRange,
  includeYears,
  listYearsLatestFirst,
  resolveYearBounds,
  useBusinessYearRange,
} from '../use-business-year-range.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { useQueryMock } = vi.hoisted(() => ({
  useQueryMock:
    vi.fn<(query: unknown, variables: unknown, options: { pause?: boolean }) => unknown>(),
}));

vi.mock('../../relay/lookup-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useLookupQuery: useQueryMock,
}));

describe('getBusinessYearRange', () => {
  it('runs from the year the business started using Accounter to the current year', () => {
    expect(
      getBusinessYearRange({ initialAccounterYear: 2019, dateEstablished: '2015-03-01' }, 2026),
    ).toEqual({ minYear: 2019, maxYear: 2026 });
  });

  it('falls back to the year the business was established', () => {
    expect(
      getBusinessYearRange({ initialAccounterYear: null, dateEstablished: '2015-03-01' }, 2026),
    ).toEqual({ minYear: 2015, maxYear: 2026 });
  });

  it('uses initialAccounterYear when there is no establishment date', () => {
    expect(
      getBusinessYearRange({ initialAccounterYear: 2021, dateEstablished: null }, 2026),
    ).toEqual({ minYear: 2021, maxYear: 2026 });
  });

  it('falls back to the default lower bound when neither is set', () => {
    expect(
      getBusinessYearRange({ initialAccounterYear: null, dateEstablished: null }, 2026),
    ).toEqual({ minYear: FALLBACK_MIN_YEAR, maxYear: 2026 });
    expect(getBusinessYearRange(null, 2026)).toEqual({ minYear: FALLBACK_MIN_YEAR, maxYear: 2026 });
  });

  it('pulls a first year after the current one back to it, so the range is never empty', () => {
    expect(getBusinessYearRange({ initialAccounterYear: 2028 }, 2026)).toEqual({
      minYear: 2026,
      maxYear: 2026,
    });
  });

  it('takes the current year at call time', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2030, 0, 1));
      expect(getBusinessYearRange(null).maxYear).toBe(2030);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('resolveYearBounds', () => {
  const business = { minYear: 2020, maxYear: 2026 };

  it("is the business's range without overrides", () => {
    expect(resolveYearBounds(business)).toEqual(business);
    expect(resolveYearBounds(business, { minYear: undefined, maxYear: undefined })).toEqual(
      business,
    );
  });

  it('replaces either side', () => {
    expect(resolveYearBounds(business, { maxYear: 2076 })).toEqual({
      minYear: 2020,
      maxYear: 2076,
    });
    expect(resolveYearBounds(business, { minYear: 2023 })).toEqual({
      minYear: 2023,
      maxYear: 2026,
    });
  });

  it('never returns an empty range when an override crosses the other side', () => {
    expect(resolveYearBounds(business, { maxYear: 2010 })).toEqual({
      minYear: 2020,
      maxYear: 2020,
    });
    expect(resolveYearBounds(business, { minYear: 2030 })).toEqual({
      minYear: 2030,
      maxYear: 2030,
    });
  });
});

describe('includeYears', () => {
  const bounds = { minYear: 2020, maxYear: 2026 };

  it('widens the range to include each year, on either side', () => {
    expect(includeYears(bounds, [2015, 2031])).toEqual({ minYear: 2015, maxYear: 2031 });
  });

  it('leaves the range as is for years inside it, unset years and non-years', () => {
    expect(includeYears(bounds, [2022, null, undefined, Number.NaN, 2023.5])).toEqual(bounds);
    expect(includeYears(bounds, [])).toEqual(bounds);
  });
});

describe('listYearsLatestFirst', () => {
  it('lists every year of the range, latest first', () => {
    expect(listYearsLatestFirst({ minYear: 2023, maxYear: 2026 })).toEqual([
      2026, 2025, 2024, 2023,
    ]);
    expect(listYearsLatestFirst({ minYear: 2026, maxYear: 2026 })).toEqual([2026]);
  });

  it('is empty for an inverted range', () => {
    expect(listYearsLatestFirst({ minYear: 2027, maxYear: 2026 })).toEqual([]);
  });
});

describe('useBusinessYearRange', () => {
  let container: HTMLDivElement;
  let root: Root;
  let result: ReturnType<typeof useBusinessYearRange> | undefined;

  function Probe(): null {
    result = useBusinessYearRange();
    return null;
  }

  const user = (activeReadScope: string[], role = 'business_owner'): UserInfo =>
    ({
      username: 'user',
      context: {
        adminBusinessId: activeReadScope[0] ?? '',
        activeReadScope,
        memberships: activeReadScope.map(businessId => ({ businessId, role })),
      },
    }) as unknown as UserInfo;

  const render = (userContext: UserInfo | null): void =>
    act(() =>
      root.render(
        <UserContext.Provider value={{ userContext, setUserContext: vi.fn() }}>
          <Probe />
        </UserContext.Provider>,
      ),
    );

  const lastPause = (): boolean | undefined => useQueryMock.mock.calls.at(-1)![2].pause;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 5, 15));
    result = undefined;
    useQueryMock.mockReset().mockReturnValue([
      {
        data: { adminContext: { id: 'b', initialAccounterYear: 2020, dateEstablished: null } },
        fetching: false,
      },
      vi.fn(),
    ]);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  it("reads the active business's years for a single-business scope", () => {
    render(user(['b']));

    expect(lastPause()).toBe(false);
    expect(result).toEqual({ minYear: 2020, maxYear: 2026, fetching: false });
  });

  it('reads them for an accountant too', () => {
    render(user(['b'], 'accountant'));

    expect(lastPause()).toBe(false);
    expect(result?.minYear).toBe(2020);
  });

  it('falls back without a request for a role the adminContext query does not admit', () => {
    render(user(['b'], 'employee'));

    expect(lastPause()).toBe(true);
    expect(result).toEqual({ minYear: FALLBACK_MIN_YEAR, maxYear: 2026, fetching: false });
  });

  it('falls back without a request for a multi-business scope', () => {
    render(user(['b', 'c']));

    expect(lastPause()).toBe(true);
    expect(result?.minYear).toBe(FALLBACK_MIN_YEAR);
  });

  it('falls back without a request when there is no user context', () => {
    render(null);

    expect(lastPause()).toBe(true);
    expect(result?.minYear).toBe(FALLBACK_MIN_YEAR);
  });

  it('falls back while loading and when the read fails', () => {
    useQueryMock.mockReturnValue([{ data: undefined, fetching: true }, vi.fn()]);
    render(user(['b']));
    expect(result).toEqual({ minYear: FALLBACK_MIN_YEAR, maxYear: 2026, fetching: true });

    useQueryMock.mockReturnValue([
      { data: undefined, fetching: false, error: new Error('forbidden') },
      vi.fn(),
    ]);
    render(user(['b']));
    expect(result).toEqual({ minYear: FALLBACK_MIN_YEAR, maxYear: 2026, fetching: false });
  });
});
