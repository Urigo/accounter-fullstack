import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserContext, type UserInfo } from '../../../../providers/user-provider.js';
import { BalanceSection } from '../balance-section.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { extendedInfoMock } = vi.hoisted(() => ({
  extendedInfoMock: vi.fn<(props: { businessID: string; filter?: unknown }) => void>(),
}));

vi.mock('../../../business-ledger/business-extended-info.js', () => ({
  BusinessExtendedInfo: (props: { businessID: string; filter?: unknown }): ReactNode => {
    extendedInfoMock(props);
    return <div data-testid="extended-info" />;
  },
}));

const userWithScope = (activeReadScope: string[]): UserInfo =>
  ({
    username: 'user',
    context: { adminBusinessId: activeReadScope[0] ?? '', activeReadScope },
  }) as unknown as UserInfo;

describe('BalanceSection', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    extendedInfoMock.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (
    url: string,
    defaultYear: number | 'all',
    user: UserInfo | null = userWithScope(['admin-business']),
  ): void =>
    act(() =>
      root.render(
        <MemoryRouter initialEntries={[url]}>
          <UserContext.Provider value={{ userContext: user, setUserContext: vi.fn() }}>
            <BalanceSection
              entityId="entity-1"
              fullscreenHref="/tax-categories/entity-1/ledger"
              defaultYear={defaultYear}
            />
          </UserContext.Provider>
        </MemoryRouter>,
      ),
    );

  const lastProps = () => extendedInfoMock.mock.calls.at(-1)![0];

  it('hands the entity and the default year of a URL without one to the balance table', () => {
    render('/tax-categories/entity-1', 2026);

    expect(lastProps()).toEqual({
      businessID: 'entity-1',
      filter: { ownerIds: ['admin-business'], fromDate: '2026-01-01', toDate: '2026-12-31' },
    });
  });

  it('hands over the year of ?year=, over the default', () => {
    render('/tax-categories/entity-1?tab=balance&year=2025', 2026);

    expect(lastProps().filter).toMatchObject({ fromDate: '2025-01-01', toDate: '2025-12-31' });
  });

  it('hands over no dates for all years', () => {
    render('/businesses/entity-1', 'all', null);

    expect(lastProps()).toEqual({ businessID: 'entity-1', filter: {} });
  });

  it('hands over no dates for ?year=all, over a default year', () => {
    render('/tax-categories/entity-1?year=all', 2026);

    expect(lastProps().filter).toEqual({ ownerIds: ['admin-business'] });
  });

  it('filters by every business of a multi-business read scope, not just the first', () => {
    render('/businesses/entity-1', 'all', userWithScope(['business-a', 'business-b']));

    expect(lastProps().filter).toEqual({ ownerIds: ['business-a', 'business-b'] });
  });

  it('does not filter by owner when the read scope is empty', () => {
    render('/businesses/entity-1', 'all', userWithScope([]));

    expect(lastProps().filter).toEqual({});
  });

  it('links the full-screen button to the given href', () => {
    render('/tax-categories/entity-1', 2026);

    expect(container.querySelector('a')?.getAttribute('href')).toBe(
      '/tax-categories/entity-1/ledger',
    );
  });

  it('shows the year filter with the selected year', () => {
    render('/tax-categories/entity-1?year=2025', 2026);

    expect(
      container.querySelector<HTMLInputElement>('[data-testid="entity-year-filter"] input')?.value,
    ).toBe('2025');
  });
});
