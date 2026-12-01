import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserContext, type UserInfo } from '../../../providers/user-provider.js';
import { LEDGER_SECTION_LIMIT, LedgerSection } from '../ledger-section.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { useQueryMock, tableMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn<(options: { variables: Record<string, unknown> }) => unknown>(),
  tableMock: vi.fn<(props: { ledgerRecordsData: unknown[] }) => void>(),
}));

vi.mock('urql', () => ({ useQuery: useQueryMock }));

vi.mock('../../ledger-table/index.js', () => ({
  LedgerTable: (props: { ledgerRecordsData: unknown[] }): ReactNode => {
    tableMock(props);
    return <div data-testid="ledger-table">{props.ledgerRecordsData.length}</div>;
  },
}));

const userContext = {
  username: 'user',
  context: { adminBusinessId: 'admin-business' },
} as unknown as UserInfo;

const records = (count: number): { id: string }[] =>
  Array.from({ length: count }, (_, index) => ({ id: `record-${index}` }));

const queryResult = (ledgerRecords: unknown[]) => [
  { data: { ledgerRecordsByFilters: ledgerRecords }, fetching: false },
  vi.fn(),
];

describe('LedgerSection (business ledger tab)', () => {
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
  });

  const render = (user: UserInfo | null = userContext): void =>
    act(() =>
      root.render(
        <UserContext.Provider value={{ userContext: user, setUserContext: vi.fn() }}>
          <LedgerSection businessId="business-1" />
        </UserContext.Provider>,
      ),
    );

  const lastVariables = (): Record<string, unknown> => useQueryMock.mock.calls.at(-1)![0].variables;
  const notice = (): Element | null => container.querySelector('[data-testid="ledger-truncation"]');

  it('asks for the business, the admin business as owner, and the explicit limit', () => {
    render();

    expect(lastVariables()).toEqual({
      financialEntityIds: ['business-1'],
      ownerIds: ['admin-business'],
      limit: LEDGER_SECTION_LIMIT,
    });
  });

  it('does not filter by owner before the user context is there', () => {
    render(null);

    expect(lastVariables().ownerIds).toBeUndefined();
  });

  it('uses the server default as its explicit limit', () => {
    expect(LEDGER_SECTION_LIMIT).toBe(10_000);
  });

  it('hands the records to the ledger table', () => {
    useQueryMock.mockReturnValue(queryResult(records(3)));
    render();

    expect(container.querySelector('[data-testid="ledger-table"]')?.textContent).toBe('3');
    expect(tableMock.mock.calls.at(-1)![0].ledgerRecordsData).toEqual(records(3));
  });

  it('shows the truncation notice when the result is exactly the limit', () => {
    useQueryMock.mockReturnValue(queryResult(records(LEDGER_SECTION_LIMIT)));
    render();

    expect(notice()?.textContent).toContain(LEDGER_SECTION_LIMIT.toLocaleString('en-US'));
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
  });
});
