import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation, useNavigationType } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useEntityYear, type EntityYear } from '../use-entity-year.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** What the probe saw on its latest render. */
let result: ReturnType<typeof useEntityYear> | undefined;
let location: ReturnType<typeof useLocation> | undefined;
let navigationType: ReturnType<typeof useNavigationType> | undefined;

function Probe({ defaultYear }: { defaultYear: EntityYear }): null {
  result = useEntityYear(defaultYear);
  location = useLocation();
  navigationType = useNavigationType();
  return null;
}

describe('useEntityYear', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    result = undefined;
    location = undefined;
    navigationType = undefined;
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  function render(url: string, defaultYear: EntityYear = 2026): void {
    act(() =>
      root.render(
        <MemoryRouter initialEntries={[url]}>
          <Probe defaultYear={defaultYear} />
        </MemoryRouter>,
      ),
    );
  }

  it('returns the default year when the URL has no year', () => {
    render('/tax-categories/1');

    expect(result?.year).toBe(2026);
    expect(result?.range).toEqual({ fromDate: '2026-01-01', toDate: '2026-12-31' });
  });

  it('returns all years, with no range, when the default is all', () => {
    render('/businesses/1', 'all');

    expect(result?.year).toBe('all');
    expect(result?.range).toBeNull();
  });

  it('gives a null range for ?year=all, whatever the default', () => {
    render('/tax-categories/1?year=all');

    expect(result?.year).toBe('all');
    expect(result?.range).toBeNull();
  });

  it('gives the whole calendar year as the range of ?year=2025', () => {
    render('/tax-categories/1?year=2025', 'all');

    expect(result?.year).toBe(2025);
    expect(result?.range).toEqual({ fromDate: '2025-01-01', toDate: '2025-12-31' });
  });

  it.each(['abc', '1800', '20x5', '2025.5', '-2025', '', '99999'])(
    'falls back to the default for the invalid year %j, leaving the URL unchanged',
    value => {
      render(`/tax-categories/1?year=${value}`);

      expect(result?.year).toBe(2026);
      expect(location?.search).toBe(`?year=${value}`);
    },
  );

  it('setYear writes the year and keeps the tab, the other params and the pathname', () => {
    render('/tax-categories/1?tab=ledger&filter=open');

    act(() => result!.setYear(2024));

    expect(result?.year).toBe(2024);
    expect(location?.pathname).toBe('/tax-categories/1');
    expect(new URLSearchParams(location?.search).get('tab')).toBe('ledger');
    expect(new URLSearchParams(location?.search).get('filter')).toBe('open');
    expect(new URLSearchParams(location?.search).get('year')).toBe('2024');
  });

  it('setYear writes all years explicitly, so a view that differs from the default is linkable', () => {
    render('/tax-categories/1?tab=ledger');

    act(() => result!.setYear('all'));

    expect(result?.year).toBe('all');
    expect(location?.search).toBe('?tab=ledger&year=all');
  });

  it('setYear replaces the history entry instead of pushing one', () => {
    render('/tax-categories/1?tab=ledger');
    expect(navigationType).toBe('POP');

    act(() => result!.setYear(2024));

    expect(navigationType).toBe('REPLACE');
  });
});
