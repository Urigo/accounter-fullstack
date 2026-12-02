import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaxCategoryPageFragmentDoc } from '../../../gql/graphql.js';
import { makeFragmentData } from '../../../gql/index.js';
import { FiltersContext } from '../../../providers/filters-context.js';
import { UserContext, type UserInfo } from '../../../providers/user-provider.js';
import { TaxCategoryPage } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../../../hooks/use-update-tax-category.js', () => ({
  useUpdateTaxCategory: () => ({ fetching: false, updateTaxCategory: vi.fn() }),
}));

vi.mock('../../common/inputs/sort-code-select.js', () => ({
  SortCodeSelect: ({ value }: { value?: number | string | null }) => (
    <span data-testid="sort-code-select">{value}</span>
  ),
}));

const userContext = {
  username: 'user',
  context: { adminBusinessId: 'admin-business' },
} as unknown as UserInfo;

type Overrides = Partial<{
  name: string;
  sortCode: { id: string; key: number; name: string } | null;
  irsCode: number | null;
  taxExcluded: boolean;
  isActive: boolean;
  createdAt: Date;
}>;

function taxCategory(overrides: Overrides = {}) {
  return makeFragmentData(
    {
      __typename: 'TaxCategory' as const,
      id: 'tax-category-1',
      ownerId: 'owner-1',
      name: 'Office supplies',
      sortCode: { id: 'sort-code-1', key: 880, name: 'Supplies' },
      irsCode: 2300,
      taxExcluded: false,
      isActive: true,
      createdAt: new Date(2022, 0, 10),
      ...overrides,
    },
    TaxCategoryPageFragmentDoc,
  );
}

describe('TaxCategoryPage', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (overrides: Overrides = {}, url = '/tax-categories/tax-category-1'): void =>
    act(() =>
      root.render(
        <MemoryRouter initialEntries={[url]}>
          <UserContext.Provider value={{ userContext, setUserContext: vi.fn() }}>
            <FiltersContext.Provider value={{ filtersContext: null, setFiltersContext: vi.fn() }}>
              <TaxCategoryPage data={taxCategory(overrides)} />
            </FiltersContext.Provider>
          </UserContext.Provider>
        </MemoryRouter>,
      ),
    );

  const badges = (): string[] =>
    [...container.querySelectorAll('[data-slot="badge"]')].map(badge => badge.textContent ?? '');

  const facts = (): string[] =>
    [...container.querySelectorAll('[data-testid="entity-fact"]')].map(
      fact => fact.textContent ?? '',
    );

  const fieldOf = (label: string): HTMLElement | null => {
    const labelElement = [...container.querySelectorAll('label')].find(
      element => element.textContent === label,
    );
    return labelElement ? document.getElementById(labelElement.htmlFor) : null;
  };

  describe('header', () => {
    it('shows the name as the page heading', () => {
      render({ name: 'Travel' });

      expect(container.querySelector('h1')?.textContent).toBe('Travel');
    });

    it('marks the page as a tax category and an active one as Active', () => {
      render({ isActive: true });

      expect(badges()).toEqual(['Tax category', 'Active']);
    });

    it('shows Inactive for an inactive category', () => {
      render({ isActive: false });

      expect(badges()).toEqual(['Tax category', 'Inactive']);
    });

    it('shows the Tax excluded badge only for a tax excluded category', () => {
      render({ taxExcluded: true });
      expect(badges()).toEqual(['Tax category', 'Active', 'Tax excluded']);

      render({ taxExcluded: false });
      expect(badges()).not.toContain('Tax excluded');
    });

    it('shows the sort code as key — name, the IRS code and the creation month', () => {
      render();

      expect(facts()).toEqual(['Sort code880 — Supplies', 'IRS code2300', 'SinceJan 2022']);
    });

    it('shows an em dash for a missing IRS code and for a missing sort code', () => {
      render({ irsCode: null, sortCode: null });

      expect(facts()).toEqual(['Sort code—', 'IRS code—', 'SinceJan 2022']);
    });
  });

  describe('tabs', () => {
    it('has Details as its only tab, and it is the active one', () => {
      render();

      const triggers = [...container.querySelectorAll('[role="tab"]')];
      expect(triggers.map(trigger => trigger.textContent)).toEqual(['Details']);
      expect(triggers[0].getAttribute('data-state')).toBe('active');
    });

    it('falls back to Details for an unknown ?tab=', () => {
      render({}, '/tax-categories/tax-category-1?tab=ledger');

      expect(container.querySelector('[role="tab"]')?.getAttribute('data-state')).toBe('active');
      expect(fieldOf('Name')).not.toBeNull();
    });

    it("fills the details fields with the category's values", () => {
      render({ name: 'Travel', taxExcluded: true, isActive: false });

      expect((fieldOf('Name') as HTMLInputElement).value).toBe('Travel');
      expect(container.querySelector('[data-testid="sort-code-select"]')?.textContent).toBe('880');
      expect((fieldOf('IRS Code') as HTMLInputElement).value).toBe('2300');
      expect(fieldOf('Tax excluded category')?.getAttribute('aria-checked')).toBe('true');
      expect(fieldOf('Active')?.getAttribute('aria-checked')).toBe('false');
    });

    it('offers no way to save yet', () => {
      render();

      expect(
        [...container.querySelectorAll('button')].some(button => button.textContent === 'Update'),
      ).toBe(false);
    });
  });
});
