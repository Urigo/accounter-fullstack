import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChargeSortByField } from '../../../../gql/graphql.js';
import { UserContext, type UserInfo } from '../../../../providers/user-provider.js';
import { getAllChargesParams } from '../../../../router/routes.js';
import { EntityChargesSection } from '../charges-section.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { useQueryMock, tableMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn<(options: { variables: Record<string, unknown> }) => unknown>(),
  tableMock: vi.fn<(props: { data: unknown[] }) => void>(),
}));

vi.mock('urql', () => ({ useQuery: useQueryMock }));

vi.mock('../../../charges/charges-table.js', () => ({
  ChargesTable: (props: { data: unknown[] }): ReactNode => {
    tableMock(props);
    return <div data-testid="charges-table">{props.data.length}</div>;
  },
}));

vi.mock('../../../common/index.js', () => ({
  MergeChargesButton: () => <button type="button">Merge</button>,
  Pagination: ({
    currentPageIndex,
    totalPages,
    onChange,
  }: {
    currentPageIndex: number;
    totalPages: number;
    onChange: (page: number) => void;
  }) => (
    <button type="button" data-testid="pagination" onClick={() => onChange(currentPageIndex + 1)}>
      {currentPageIndex + 1} / {totalPages}
    </button>
  ),
}));

const userContext = {
  username: 'user',
  context: { adminBusinessId: 'admin-business' },
} as unknown as UserInfo;

const queryResult = (totalPages: number, nodes: unknown[] = [{ id: 'charge-1' }]) => [
  { data: { allCharges: { nodes, pageInfo: { totalPages } } }, fetching: false },
  vi.fn(),
];

describe('EntityChargesSection', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useQueryMock.mockReset().mockReturnValue(queryResult(1));
    tableMock.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (user: UserInfo | null = userContext): void =>
    act(() =>
      root.render(
        <MemoryRouter>
          <UserContext.Provider value={{ userContext: user, setUserContext: vi.fn() }}>
            <EntityChargesSection
              entityId="entity-1"
              description="Charges that touch this entity"
            />
          </UserContext.Provider>
        </MemoryRouter>,
      ),
    );

  const lastVariables = (): Record<string, unknown> => useQueryMock.mock.calls.at(-1)![0].variables;

  it('asks for the entity, the admin business, newest first, page 0 and 10 per page', () => {
    render();

    expect(lastVariables()).toEqual({
      filters: {
        byOwners: ['admin-business'],
        sortBy: { field: ChargeSortByField.Date, asc: false },
        byBusinesses: ['entity-1'],
      },
      page: 0,
      limit: 10,
    });
  });

  it('does not filter by owner before the user context is there', () => {
    render(null);

    expect((lastVariables().filters as { byOwners?: string[] }).byOwners).toBeUndefined();
  });

  it('renders the description and the charges', () => {
    useQueryMock.mockReturnValue(queryResult(1, [{ id: 'a' }, { id: 'b' }]));
    render();

    expect(container.textContent).toContain('Charges that touch this entity');
    expect(container.querySelector('[data-testid="charges-table"]')?.textContent).toBe('2');
  });

  it('shows no pagination for a single page', () => {
    render();

    expect(container.querySelector('[data-testid="pagination"]')).toBeNull();
  });

  it('shows pagination for several pages, and changing the page changes the page variable', () => {
    useQueryMock.mockReturnValue(queryResult(3));
    render();
    expect(container.querySelector('[data-testid="pagination"]')?.textContent).toBe('1 / 3');

    act(() =>
      container
        .querySelector<HTMLButtonElement>('[data-testid="pagination"]')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true })),
    );

    expect(lastVariables().page).toBe(1);
  });

  it('links to All Charges with the same entity, owner and sort', () => {
    render();

    const link = [...container.querySelectorAll('a')].find(a =>
      a.textContent?.includes('Open in All Charges'),
    );
    const expected = `/charges${getAllChargesParams({
      byBusinesses: ['entity-1'],
      byOwners: ['admin-business'],
      sortBy: { field: ChargeSortByField.Date, asc: false },
    })}`;
    expect(link?.getAttribute('href')).toBe(expected);
  });

  it('shows a loading note while the first page is fetching', () => {
    useQueryMock.mockReturnValue([{ data: undefined, fetching: true }, vi.fn()]);
    render();

    expect(container.textContent).toContain('Loading charges...');
  });
});
