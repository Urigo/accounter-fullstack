// @vitest-environment happy-dom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { Building2, FileText, Notebook } from 'lucide-react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FiltersContext } from '@/providers/filters-context.js';
import { EntityPageLayout, type EntityTab } from '../entity-page-layout.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Tab = 'details' | 'charges' | 'ledger';

function tabs(overrides: Partial<Record<Tab, Partial<EntityTab<Tab>>>> = {}): EntityTab<Tab>[] {
  const base: EntityTab<Tab>[] = [
    {
      value: 'details',
      label: 'Details',
      icon: Building2,
      content: <div data-testid="details-content" />,
    },
    {
      value: 'charges',
      label: 'Charges',
      icon: FileText,
      content: <div data-testid="charges-content" />,
    },
    {
      value: 'ledger',
      label: 'Ledger',
      icon: Notebook,
      content: <div data-testid="ledger-content" />,
    },
  ];
  return base.map(tab => ({ ...tab, ...overrides[tab.value] }));
}

describe('EntityPageLayout', () => {
  let container: HTMLDivElement;
  let root: Root;
  let location: ReturnType<typeof useLocation> | undefined;
  const setFiltersContext = vi.fn();

  function LocationProbe(): null {
    location = useLocation();
    return null;
  }

  beforeEach(() => {
    location = undefined;
    setFiltersContext.mockReset();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  function render(url: string, entityTabs: EntityTab<Tab>[] = tabs()): void {
    act(() =>
      root.render(
        <MemoryRouter initialEntries={[url]}>
          <FiltersContext.Provider value={{ filtersContext: null, setFiltersContext }}>
            <LocationProbe />
            <EntityPageLayout
              header={<div data-testid="header" />}
              tabs={entityTabs}
              defaultTab="details"
            />
          </FiltersContext.Provider>
        </MemoryRouter>,
      ),
    );
  }

  const triggers = (): Element[] => [...container.querySelectorAll('[role="tab"]')];
  const triggerLabels = (): string[] =>
    triggers().map(trigger => trigger.textContent?.trim() ?? '');
  const mountedContents = (): string[] =>
    [...container.querySelectorAll('[data-testid$="-content"]')].map(
      element => element.getAttribute('data-testid')!,
    );
  const tabsList = (): Element => container.querySelector('[data-slot="tabs-list"]')!;

  describe('triggers', () => {
    it('renders one per tab, carrying its label', () => {
      render('/entity/1');

      expect(triggerLabels()).toEqual(['Details', 'Charges', 'Ledger']);
    });

    it('skips disabled and unlisted tabs', () => {
      render('/entity/1', tabs({ ledger: { enabled: false }, charges: { listed: false } }));

      expect(triggerLabels()).toEqual(['Details']);
    });

    it('marks the default tab selected when the URL names none', () => {
      render('/entity/1');

      const selected = triggers().find(trigger => trigger.getAttribute('aria-selected') === 'true');
      expect(selected?.textContent?.trim()).toBe('Details');
    });

    it('sets ?tab= when clicked, keeping other params', () => {
      render('/entity/1?year=2024');

      const ledgerTrigger = triggers().find(trigger => trigger.textContent?.trim() === 'Ledger')!;
      act(() => {
        ledgerTrigger.dispatchEvent(
          new MouseEvent('mousedown', { bubbles: true, button: 0, cancelable: true }),
        );
      });

      const params = new URLSearchParams(location?.search);
      expect(location?.pathname).toBe('/entity/1');
      expect(params.get('tab')).toBe('ledger');
      expect(params.get('year')).toBe('2024');
      expect(mountedContents()).toEqual(['ledger-content']);
    });
  });

  describe('content', () => {
    it('mounts only the active tab', () => {
      render('/entity/1?tab=ledger');

      expect(mountedContents()).toEqual(['ledger-content']);
    });

    it('renders neither trigger nor content for a disabled tab, and its URL value falls back', () => {
      render('/entity/1?tab=ledger', tabs({ ledger: { enabled: false } }));

      expect(triggerLabels()).toEqual(['Details', 'Charges']);
      expect(mountedContents()).toEqual(['details-content']);
    });

    it('renders an unlisted tab by URL, without a trigger', () => {
      render('/entity/1?tab=charges', tabs({ charges: { listed: false } }));

      expect(triggerLabels()).toEqual(['Details', 'Ledger']);
      expect(mountedContents()).toEqual(['charges-content']);
    });
  });

  describe('default tab', () => {
    it('falls back to the first enabled tab when defaultTab is not enabled', () => {
      act(() =>
        root.render(
          <MemoryRouter initialEntries={['/entity/1']}>
            <EntityPageLayout
              header={null}
              tabs={tabs({ details: { enabled: false } })}
              defaultTab="details"
            />
          </MemoryRouter>,
        ),
      );

      expect(mountedContents()).toEqual(['charges-content']);
      const selected = triggers().find(trigger => trigger.getAttribute('aria-selected') === 'true');
      expect(selected?.textContent?.trim()).toBe('Charges');
    });
  });

  it('renders the header slot', () => {
    render('/entity/1');

    expect(container.querySelector('[data-testid="header"]')).not.toBeNull();
  });

  it('clears the filters context on mount', () => {
    render('/entity/1');

    expect(setFiltersContext).toHaveBeenCalledWith(null);
  });

  describe('grid class', () => {
    it.each([
      ['three tabs', tabs(), 'grid-cols-3 sm:grid-cols-3 lg:grid-cols-3'],
      ['two enabled tabs', tabs({ ledger: { enabled: false } }), 'grid-cols-2 sm:grid-cols-2 lg:grid-cols-2'],
      // An unlisted tab has no trigger, so it takes no column
      ['two listed tabs', tabs({ ledger: { listed: false } }), 'grid-cols-2 sm:grid-cols-2 lg:grid-cols-2'],
    ])('matches the visible-tab count: %s', (_name, entityTabs, expected) => {
      render('/entity/1', entityTabs);

      expect(tabsList().className).toContain(expected);
    });

    it('stops at eight columns and wraps beyond that', () => {
      const many = Array.from({ length: 10 }, (_, index) => ({
        value: `tab-${index}`,
        label: `Tab ${index}`,
        icon: Building2,
        content: <div />,
      }));
      act(() =>
        root.render(
          <MemoryRouter>
            <EntityPageLayout header={null} tabs={many} defaultTab="tab-0" />
          </MemoryRouter>,
        ),
      );

      expect(tabsList().className).toContain('grid-cols-8 sm:grid-cols-4 lg:grid-cols-8');
    });
  });
});
