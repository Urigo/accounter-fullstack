import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BusinessesSection } from '../businesses-section.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TAX_CATEGORY_ID = '2f4c1c1e-7a4b-4a53-9a43-5d1c5e0c9b11';

const businesses = [
  { id: 'business-1', name: 'Acme Ltd' },
  { id: 'business-2', name: 'Globex' },
];

describe('BusinessesSection', () => {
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

  const render = (list: { id: string; name: string }[]): void =>
    act(() =>
      root.render(
        <MemoryRouter>
          <BusinessesSection taxCategoryId={TAX_CATEGORY_ID} businesses={list} />
        </MemoryRouter>,
      ),
    );

  const links = (): HTMLAnchorElement[] => [...container.querySelectorAll('a')];

  const directoryLink = (): HTMLAnchorElement | undefined =>
    links().find(link => link.textContent?.includes('Open in businesses'));

  it('links each business to its page', () => {
    render(businesses);

    const businessLinks = links().filter(link =>
      link.getAttribute('href')?.startsWith('/businesses/'),
    );
    expect(businessLinks.map(link => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Acme Ltd', '/businesses/business-1'],
      ['Globex', '/businesses/business-2'],
    ]);
  });

  it('links to the businesses directory filtered by this tax category', () => {
    render(businesses);

    const href = directoryLink()?.getAttribute('href') ?? '';
    const url = new URL(href, 'http://localhost');
    expect(url.pathname).toBe('/businesses');
    expect(
      JSON.parse(decodeURIComponent(url.searchParams.get('businessesFilters') ?? '')),
    ).toEqual({ taxCategoryIds: [TAX_CATEGORY_ID] });
  });

  it('shows an empty state and no business links when there are none', () => {
    render([]);

    expect(container.textContent).toContain('No businesses use this tax category as their default');
    expect(container.querySelector('ul')).toBeNull();
    expect(directoryLink()).toBeUndefined();
  });
});
