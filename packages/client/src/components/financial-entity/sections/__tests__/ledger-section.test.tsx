import { print, type DocumentNode } from 'graphql';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FinancialEntityLedgerSectionDocument } from '../../../../gql/graphql.js';
import { UserContext, type UserInfo } from '../../../../providers/user-provider.js';
import { LEDGER_SECTION_LIMIT, LedgerSection } from '../ledger-section.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { useQueryMock, tableMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn<(options: { variables: Record<string, unknown> }) => unknown>(),
  tableMock: vi.fn<(props: { ledgerRecordsData: unknown[] }) => void>(),
}));

// The section reads its query through Relay, in the shape urql's `useQuery` gives.
vi.mock('../../../../relay/mirrored-query.js', () => ({
  useMirroredQuery: (query: unknown, variables: Record<string, unknown>) =>
    useQueryMock({ query, variables } as { variables: Record<string, unknown> }),
}));

/** The business started using Accounter in 2020; the current year is 2026 */
vi.mock('@/hooks/use-business-year-range.js', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-business-year-range.js')>()),
  useBusinessYearRange: () => ({ minYear: 2020, maxYear: 2026, fetching: false }),
}));

vi.mock('../../../ledger-table/index.js', () => ({
  LedgerTable: (props: { ledgerRecordsData: unknown[] }): ReactNode => {
    tableMock(props);
    return <div data-testid="ledger-table">{props.ledgerRecordsData.length}</div>;
  },
}));

const userWithScope = (activeReadScope: string[]): UserInfo =>
  ({
    username: 'user',
    context: { adminBusinessId: activeReadScope[0] ?? '', activeReadScope },
  }) as unknown as UserInfo;

const userContext = userWithScope(['admin-business']);

const records = (count: number): { id: string }[] =>
  Array.from({ length: count }, (_, index) => ({ id: `record-${index}` }));

const queryResult = (ledgerRecords: unknown[]) => [
  { data: { ledgerRecordsByFilters: ledgerRecords }, fetching: false },
  vi.fn(),
];

describe('LedgerSection', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useQueryMock.mockReset().mockReturnValue(queryResult(records(2)));
    tableMock.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.querySelectorAll('[data-slot="popover-content"]').forEach(node => node.remove());
  });

  const render = (
    user: UserInfo | null = userContext,
    url = '/businesses/entity-1',
    defaultYear: number | 'all' = 'all',
    bounds: { minYear?: number; maxYear?: number } = {},
  ): void =>
    act(() =>
      root.render(
        <MemoryRouter initialEntries={[url]}>
          <UserContext.Provider value={{ userContext: user, setUserContext: vi.fn() }}>
            <LedgerSection entityId="entity-1" defaultYear={defaultYear} {...bounds} />
          </UserContext.Provider>
        </MemoryRouter>,
      ),
    );

  const lastVariables = (): Record<string, unknown> => useQueryMock.mock.calls.at(-1)![0].variables;
  const notice = (): Element | null => container.querySelector('[data-testid="ledger-truncation"]');

  /** The year buttons of the open picker's grid, by label */
  const gridYears = (): Map<string, HTMLButtonElement> =>
    new Map(
      [...document.body.querySelectorAll<HTMLButtonElement>('[data-slot="year-picker"] button')]
        .filter(button => /^\d{4}$/.test(button.textContent ?? ''))
        .map(button => [button.textContent!, button]),
    );

  it('asks for the entity, the single scoped business as owner, the explicit limit, and no dates for all years', () => {
    render();

    expect(lastVariables()).toEqual({
      financialEntityIds: ['entity-1'],
      ownerIds: ['admin-business'],
      limit: LEDGER_SECTION_LIMIT,
      fromAnyDate: undefined,
      toAnyDate: undefined,
    });
  });

  it('asks for the whole default year when the URL has none', () => {
    render(userContext, '/tax-categories/entity-1', 2026);

    expect(lastVariables()).toMatchObject({ fromAnyDate: '2026-01-01', toAnyDate: '2026-12-31' });
  });

  it('asks for the year in ?year=, over the default', () => {
    render(userContext, '/tax-categories/entity-1?tab=ledger&year=2025', 2026);

    expect(lastVariables()).toMatchObject({ fromAnyDate: '2025-01-01', toAnyDate: '2025-12-31' });
  });

  it('asks for no dates for ?year=all, over a default year', () => {
    render(userContext, '/tax-categories/entity-1?year=all', 2026);

    expect(lastVariables().fromAnyDate).toBeUndefined();
    expect(lastVariables().toAnyDate).toBeUndefined();
  });

  it('asks again for the new year when the year changes, without a loader', () => {
    render(userContext, '/tax-categories/entity-1', 2026);
    const calls = useQueryMock.mock.calls.length;

    act(() => {
      const picker = container.querySelector('input')!;
      picker.click();
    });
    const pick = [...document.body.querySelectorAll('[data-slot="year-picker"] button')].find(
      button => button.textContent === '2025',
    ) as HTMLButtonElement;
    act(() => pick.click());

    expect(useQueryMock.mock.calls.length).toBeGreaterThan(calls);
    expect(lastVariables()).toMatchObject({ fromAnyDate: '2025-01-01', toAnyDate: '2025-12-31' });
  });

  it('shows the year filter with the selected year', () => {
    render(userContext, '/tax-categories/entity-1?year=2025', 2026);

    expect(container.querySelector<HTMLInputElement>('[data-testid="entity-year-filter"] input')?.value).toBe('2025');
  });

  it('asks for every business in a multi-business read scope, not just the first', () => {
    render(userWithScope(['business-a', 'business-b']));

    expect(lastVariables().ownerIds).toEqual(['business-a', 'business-b']);
  });

  it('does not filter by owner before the user context is there', () => {
    render(null);

    expect(lastVariables().ownerIds).toBeUndefined();
  });

  it('does not filter by owner when the read scope is empty', () => {
    render(userWithScope([]));

    expect(lastVariables().ownerIds).toBeUndefined();
  });

  it('uses the server default as its explicit limit', () => {
    expect(LEDGER_SECTION_LIMIT).toBe(10_000);
  });

  it('asks the server for the newest records first, so a capped result drops the oldest', () => {
    render();

    // The query sent is the Relay copy of this one (`mirrored-documents.test.ts` checks the copy).
    expect(print(FinancialEntityLedgerSectionDocument as unknown as DocumentNode)).toContain(
      'newestFirst: true',
    );
  });

  it('hands the records to the ledger table oldest first, reversing the newest-first result', () => {
    useQueryMock.mockReturnValue(queryResult(records(3)));
    render();

    expect(container.querySelector('[data-testid="ledger-table"]')?.textContent).toBe('3');
    expect(tableMock.mock.calls.at(-1)![0].ledgerRecordsData).toEqual(records(3).reverse());
  });

  it('shows the truncation notice when the result is exactly the limit', () => {
    useQueryMock.mockReturnValue(queryResult(records(LEDGER_SECTION_LIMIT)));
    render();

    expect(notice()?.textContent).toContain('newest 10,000 records');
    expect(notice()?.textContent).toContain('older records may be missing');
  });

  it('hides the notice below the limit', () => {
    useQueryMock.mockReturnValue(queryResult(records(LEDGER_SECTION_LIMIT - 1)));
    render();

    expect(notice()).toBeNull();
  });

  it('shows a loading note while fetching', () => {
    useQueryMock.mockReturnValue([{ data: undefined, fetching: true }, vi.fn()]);
    render();

    expect(container.textContent).toContain('Loading ledger records');
    expect(container.querySelector('[data-testid="ledger-table"]')).toBeNull();
    // The filter stays, so a year change does not close the picker the user is in
    expect(container.querySelector('[data-testid="entity-year-filter"]')).not.toBeNull();
  });

  it("offers the business's years in the filter by default", () => {
    render(userContext, '/tax-categories/entity-1', 2026);

    act(() => container.querySelector<HTMLInputElement>('[data-testid="entity-year-filter"] input')!.click());

    expect(gridYears().get('2019')?.disabled).toBe(true);
    expect(gridYears().get('2020')?.disabled).toBe(false);
    expect(gridYears().get('2027')?.disabled).toBe(true);
  });

  it('passes minYear and maxYear to the year and the filter', () => {
    render(userContext, '/tax-categories/entity-1', 2023, { minYear: 2025, maxYear: 2027 });

    // The default year is clamped to the overridden range
    expect(lastVariables()).toMatchObject({ fromAnyDate: '2025-01-01', toAnyDate: '2025-12-31' });

    act(() => container.querySelector<HTMLInputElement>('[data-testid="entity-year-filter"] input')!.click());

    expect(gridYears().get('2024')?.disabled).toBe(true);
    expect(gridYears().get('2027')?.disabled).toBe(false);
  });
});
