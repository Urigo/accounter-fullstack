import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChargeSortByField } from '../../../../gql/graphql.js';
import { UserContext, type UserInfo } from '../../../../providers/user-provider.js';
import { getAllChargesParams } from '../../../../router/routes.js';
import { EntityChargesSection } from '../charges-section.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type ListProps = {
  filter: Record<string, unknown>;
  isAllOpened: boolean;
  actionsContainer: HTMLElement | null;
};

const { listMock } = vi.hoisted(() => ({ listMock: vi.fn<(props: ListProps) => void>() }));

// The list is All Charges' own, with its tests; here only what the tab hands it matters.
vi.mock('../../../../relay/all-charges/filtered-charges.js', () => ({
  FilteredCharges: (props: ListProps): ReactNode => {
    listMock(props);
    return <div data-testid="charges-list" />;
  },
  ListError: () => null,
  ExpandAllButton: ({ isAllOpened, onToggle }: { isAllOpened: boolean; onToggle: () => void }) => (
    <button type="button" aria-pressed={isAllOpened} onClick={onToggle}>
      Expand all
    </button>
  ),
}));

vi.mock('../../../../relay/environment.js', () => ({
  RelayProvider: ({ children }: { children: ReactNode }) => children,
}));

const userContext = {
  username: 'user',
  context: { adminBusinessId: 'admin-business' },
} as unknown as UserInfo;

const FILTER = {
  byBusinesses: ['entity-1'],
  byOwners: ['admin-business'],
  sortBy: { field: ChargeSortByField.Date, asc: false },
};

describe('EntityChargesSection', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    listMock.mockReset();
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

  const lastProps = (): ListProps => listMock.mock.lastCall![0];

  it('lists the charges of the entity in the admin business, newest first', () => {
    render();

    expect(lastProps().filter).toEqual(FILTER);
    expect(container.textContent).toContain('Charges that touch this entity');
  });

  it('does not filter by owner before the user context is there', () => {
    render(null);

    expect(lastProps().filter.byOwners).toBeUndefined();
  });

  it('gives the list a place in the header for its count and download', () => {
    render();

    const actions = lastProps().actionsContainer;
    expect(actions).toBeInstanceOf(HTMLElement);
    expect(container.contains(actions)).toBe(true);
    // Above the list, beside the header's buttons
    const list = container.querySelector('[data-testid="charges-list"]')!;
    expect(actions!.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('expands every charge, and collapses them again', () => {
    render();
    const button = [...container.querySelectorAll('button')].find(b =>
      b.textContent?.includes('Expand all'),
    )!;

    act(() => button.click());
    expect(lastProps().isAllOpened).toBe(true);

    act(() => button.click());
    expect(lastProps().isAllOpened).toBe(false);
  });

  it('links to All Charges with the same entity, owner and sort', () => {
    render();

    const link = [...container.querySelectorAll('a')].find(a =>
      a.textContent?.includes('Open in All Charges'),
    );
    expect(link?.getAttribute('href')).toBe(`/charges${getAllChargesParams(FILTER)}`);
  });
});
