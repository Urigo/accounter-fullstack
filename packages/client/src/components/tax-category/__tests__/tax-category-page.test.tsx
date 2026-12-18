import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatIrsCode } from '../../../helpers/irs-codes.js';
import { FiltersContext } from '../../../providers/filters-context.js';
import { UserContext, type UserInfo } from '../../../providers/user-provider.js';
import type { TaxCategory_entity$key } from '../../../relay/__generated__/TaxCategory_entity.graphql.js';
import { fragmentKey } from '../../../relay/testing.js';
import { TaxCategoryPage } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { updateTaxCategoryMock } = vi.hoisted(() => ({ updateTaxCategoryMock: vi.fn() }));

// Every fragment of the page (its own, the header's, the details') reads the same plain data
vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

vi.mock('../../../hooks/use-update-tax-category.js', () => ({
  useUpdateTaxCategory: () => ({ fetching: false, updateTaxCategory: updateTaxCategoryMock }),
}));

vi.mock('../../../hooks/use-get-sort-codes.js', () => ({
  useGetSortCodes: () => ({ fetching: false, refresh: vi.fn(), sortCodes: [], selectableSortCodes: [] }),
}));

vi.mock('../../common/inputs/sort-code-select.js', () => ({
  SortCodeSelect: ({ value }: { value?: number | string | null }) => (
    <span data-testid="sort-code-select">{value}</span>
  ),
}));

vi.mock('../../financial-entity/sections/charges-section.js', () => ({
  EntityChargesSection: (props: { entityId: string; description: string }) => (
    <div data-testid="charges-section" data-entity-id={props.entityId}>
      {props.description}
    </div>
  ),
}));

vi.mock('../../financial-entity/sections/ledger-section.js', () => ({
  LedgerSection: (props: { entityId: string; defaultYear: number | 'all' }) => (
    <div
      data-testid="ledger-section"
      data-entity-id={props.entityId}
      data-default-year={props.defaultYear}
    />
  ),
}));

vi.mock('../../financial-entity/sections/balance-section.js', () => ({
  BalanceSection: (props: {
    entityId: string;
    fullscreenHref: string;
    defaultYear: number | 'all';
  }) => (
    <div
      data-testid="balance-section"
      data-entity-id={props.entityId}
      data-fullscreen-href={props.fullscreenHref}
      data-default-year={props.defaultYear}
    />
  ),
}));

const userContext = {
  username: 'user',
  context: {
    adminBusinessId: 'admin-business',
    memberships: [{ businessId: 'owner-1', role: 'business_owner' }],
  },
} as unknown as UserInfo;

const employeeContext = {
  username: 'user',
  context: {
    adminBusinessId: 'admin-business',
    memberships: [{ businessId: 'owner-1', role: 'employee' }],
  },
} as unknown as UserInfo;

type Overrides = Partial<{
  name: string;
  sortCode: { id: string; key: number; name: string; defaultIrsCode?: number | null } | null;
  irsCode: number | null;
  taxExcluded: boolean;
  revalueAtYearEnd: boolean;
  isActive: boolean;
  createdAt: Date;
  businesses: { id: string; name: string }[];
}>;

function taxCategory(overrides: Overrides = {}): TaxCategory_entity$key {
  return fragmentKey<TaxCategory_entity$key>({
      __typename: 'TaxCategory',
      id: 'tax-category-1',
      ownerId: 'owner-1',
      name: 'Office supplies',
      sortCode: { id: 'sort-code-1', key: 880, name: 'Supplies' },
      irsCode: 2300,
      taxExcluded: false,
      revalueAtYearEnd: false,
      isActive: true,
      createdAt: new Date(2022, 0, 10),
      businesses: [
        { id: 'business-1', name: 'Acme Ltd' },
        { id: 'business-2', name: 'Globex' },
      ],
      ...overrides,
  });
}

/** Lets the tabs that load their code on demand (Charges) finish loading it. */
const loadLazyTabs = () =>
  act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });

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

  const render = (
    overrides: Overrides = {},
    url = '/tax-categories/tax-category-1',
    user: UserInfo = userContext,
    onSaved: () => void = vi.fn(),
  ): void =>
    act(() =>
      root.render(
        <MemoryRouter initialEntries={[url]}>
          <UserContext.Provider value={{ userContext: user, setUserContext: vi.fn() }}>
            <FiltersContext.Provider value={{ filtersContext: null, setFiltersContext: vi.fn() }}>
              <TaxCategoryPage entity={taxCategory(overrides)} onSaved={onSaved} />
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

    it('shows the Revalued at year-end badge only for a category revalued at year-end', () => {
      render({ revalueAtYearEnd: true });
      expect(badges()).toEqual(['Tax category', 'Active', 'Revalued at year-end']);

      render({ revalueAtYearEnd: false });
      expect(badges()).not.toContain('Revalued at year-end');
    });

    it('shows the sort code as key — name, the IRS code and the creation month', () => {
      render();

      expect(facts()).toEqual(['Sort code880 — Supplies', 'IRS code2300', 'SinceJan 2022']);
    });

    it('shows an em dash for a missing IRS code and for a missing sort code', () => {
      render({ irsCode: null, sortCode: null });

      expect(facts()).toEqual(['Sort code—', 'IRS code—', 'SinceJan 2022']);
    });

    it("shows the sort code's default IRS code, marked as such, for a category without one", () => {
      render({
        irsCode: null,
        sortCode: { id: 'sort-code-1', key: 880, name: 'Supplies', defaultIrsCode: 2400 },
      });

      expect(facts()).toContain('IRS code2400 (sort code default)');
    });

    it("marks an IRS code equal to the sort code's default as a redundant override", () => {
      render({
        irsCode: 2400,
        sortCode: { id: 'sort-code-1', key: 880, name: 'Supplies', defaultIrsCode: 2400 },
      });

      expect(facts()).toContain('IRS code2400 (redundant override)');
    });

    it("marks an IRS code that differs from the sort code's default as an override", () => {
      render({
        sortCode: { id: 'sort-code-1', key: 880, name: 'Supplies', defaultIrsCode: 2400 },
      });

      expect(facts()).toContain('IRS code2300 (override)');
    });
  });

  describe('tabs', () => {
    it('has Details, Charges, Ledger, Balance and Businesses tabs, and Details is the active one', () => {
      render();

      const triggers = [...container.querySelectorAll('[role="tab"]')];
      expect(triggers.map(trigger => trigger.textContent)).toEqual([
        'Details',
        'Charges',
        'Ledger',
        'Balance',
        'Businesses (2)',
      ]);
      expect(triggers[0].getAttribute('data-state')).toBe('active');
    });

    it('mounts the charges section with the category id on ?tab=charges', async () => {
      render({}, '/tax-categories/tax-category-1?tab=charges');
      await loadLazyTabs();

      const triggers = [...container.querySelectorAll('[role="tab"]')];
      expect(triggers[1].getAttribute('data-state')).toBe('active');
      const section = container.querySelector('[data-testid="charges-section"]');
      expect(section?.getAttribute('data-entity-id')).toBe('tax-category-1');
      expect(section?.textContent).toBe(
        'Charges whose transactions, documents or ledger records reference this tax category',
      );
    });

    it('mounts the ledger section with the category id and the current year on ?tab=ledger', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 5, 15));
      try {
        render({}, '/tax-categories/tax-category-1?tab=ledger');
      } finally {
        vi.useRealTimers();
      }

      const triggers = [...container.querySelectorAll('[role="tab"]')];
      expect(triggers[2].getAttribute('data-state')).toBe('active');
      const section = container.querySelector('[data-testid="ledger-section"]');
      expect(section?.getAttribute('data-entity-id')).toBe('tax-category-1');
      expect(section?.getAttribute('data-default-year')).toBe('2026');
    });

    it('mounts the balance section on the current year, linked to the full-screen ledger, on ?tab=balance', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 5, 15));
      try {
        render({}, '/tax-categories/tax-category-1?tab=balance');
      } finally {
        vi.useRealTimers();
      }

      const triggers = [...container.querySelectorAll('[role="tab"]')];
      expect(triggers[3].getAttribute('data-state')).toBe('active');
      const section = container.querySelector('[data-testid="balance-section"]');
      expect(section?.getAttribute('data-entity-id')).toBe('tax-category-1');
      expect(section?.getAttribute('data-fullscreen-href')).toBe(
        '/tax-categories/tax-category-1/ledger',
      );
      expect(section?.getAttribute('data-default-year')).toBe('2026');
    });

    it('counts zero businesses in the tab label', () => {
      render({ businesses: [] });

      const triggers = [...container.querySelectorAll('[role="tab"]')];
      expect(triggers[4].textContent).toBe('Businesses (0)');
    });

    it('lists the businesses on ?tab=businesses', () => {
      render({}, '/tax-categories/tax-category-1?tab=businesses');

      const triggers = [...container.querySelectorAll('[role="tab"]')];
      expect(triggers[4].getAttribute('data-state')).toBe('active');
      const hrefs = [...container.querySelectorAll('a')].map(link => link.getAttribute('href'));
      expect(hrefs).toContain('/businesses/business-1');
      expect(hrefs).toContain('/businesses/business-2');
    });

    it('falls back to Details for an unknown ?tab=', () => {
      render({}, '/tax-categories/tax-category-1?tab=bogus');

      expect(container.querySelector('[role="tab"]')?.getAttribute('data-state')).toBe('active');
      expect(fieldOf('Name')).not.toBeNull();
    });

    it("fills the details fields with the category's values", () => {
      render({ name: 'Travel', taxExcluded: true, isActive: false });

      expect((fieldOf('Name') as HTMLInputElement).value).toBe('Travel');
      expect(container.querySelector('[data-testid="sort-code-select"]')?.textContent).toBe('880');
      // A combobox: the trigger shows the code's label (2300 is not in the SHAAM 6111 lists).
      expect(fieldOf('IRS Code')?.textContent).toBe(formatIrsCode(2300));
      expect(fieldOf('Tax excluded category')?.getAttribute('aria-checked')).toBe('true');
      expect(fieldOf('Active')?.getAttribute('aria-checked')).toBe('false');
    });

    it('offers an editor Save, and anyone else a read-only form', () => {
      render();
      expect(container.querySelector('button[type="submit"]')).not.toBeNull();

      render({}, undefined, employeeContext);
      expect(container.querySelector('button[type="submit"]')).toBeNull();
      expect(container.querySelector('fieldset[disabled]')).not.toBeNull();
    });
  });

  describe('after a save', () => {
    it('reports the save to the screen', async () => {
      updateTaxCategoryMock.mockResolvedValue({ id: 'tax-category-1' });
      const onSaved = vi.fn();
      render({}, undefined, userContext, onSaved);

      await act(async () => {
        container
          .querySelector('form')!
          .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });

      expect(onSaved).toHaveBeenCalledOnce();
    });

    it('shows the stored values in the header and the fields once the data arrives', () => {
      render({ name: 'Office supplies', isActive: true });
      expect(badges()).toEqual(['Tax category', 'Active']);

      render({ name: 'Travel', isActive: false });

      expect(container.querySelector('h1')?.textContent).toBe('Travel');
      expect(badges()).toEqual(['Tax category', 'Inactive']);
      expect((fieldOf('Name') as HTMLInputElement).value).toBe('Travel');
      expect(fieldOf('Active')?.getAttribute('aria-checked')).toBe('false');
      expect(container.querySelector('.border-green-500')).toBeNull();
    });
  });
});
