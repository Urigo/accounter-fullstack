import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, MemoryRouter, useLocation, useNavigationType } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shouldRevalidateEntityScreen } from '../../../router/loaders/should-revalidate-entity-screen.js';
import { useEntityTab } from '../use-entity-tab.js';

const TABS = ['contact', 'ledger', 'balance'] as const;
type Tab = (typeof TABS)[number];

/** What the probe saw on its latest render. */
let activeTab: Tab | undefined;
let setTab: ((tab: Tab) => void) | undefined;
let location: ReturnType<typeof useLocation> | undefined;
let navigationType: ReturnType<typeof useNavigationType> | undefined;

function Probe({ allowed = TABS }: { allowed?: readonly Tab[] }): null {
  [activeTab, setTab] = useEntityTab(allowed, 'contact');
  location = useLocation();
  navigationType = useNavigationType();
  return null;
}

describe('useEntityTab', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    activeTab = undefined;
    setTab = undefined;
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

  function render(url: string, allowed?: readonly Tab[]): void {
    act(() =>
      root.render(
        <MemoryRouter initialEntries={[url]}>
          <Probe allowed={allowed} />
        </MemoryRouter>,
      ),
    );
  }

  it('returns the default tab when the URL has no tab', () => {
    render('/businesses/1');

    expect(activeTab).toBe('contact');
  });

  it('returns the tab named by the URL', () => {
    render('/businesses/1?tab=ledger');

    expect(activeTab).toBe('ledger');
  });

  it('falls back to the default for an unknown tab, leaving the URL unchanged', () => {
    render('/businesses/1?tab=bogus&year=2026');

    expect(activeTab).toBe('contact');
    expect(location?.pathname).toBe('/businesses/1');
    expect(location?.search).toBe('?tab=bogus&year=2026');
  });

  it('falls back to the default for a tab that is not allowed', () => {
    render('/businesses/1?tab=ledger', ['contact', 'balance']);

    expect(activeTab).toBe('contact');
  });

  it('follows the allowed list when it changes', () => {
    render('/businesses/1?tab=ledger', ['contact', 'balance']);
    expect(activeTab).toBe('contact');

    render('/businesses/1?tab=ledger', TABS);
    expect(activeTab).toBe('ledger');
  });

  it('setTab keeps the other search params and the pathname', () => {
    render('/businesses/1?year=2026&tab=contact&filter=open');

    act(() => setTab!('ledger'));

    expect(activeTab).toBe('ledger');
    expect(location?.pathname).toBe('/businesses/1');
    expect(new URLSearchParams(location?.search).get('year')).toBe('2026');
    expect(new URLSearchParams(location?.search).get('filter')).toBe('open');
    expect(new URLSearchParams(location?.search).get('tab')).toBe('ledger');
  });

  it('setTab adds the tab when the URL had none', () => {
    render('/businesses/1?year=2026');

    act(() => setTab!('balance'));

    expect(location?.search).toBe('?year=2026&tab=balance');
  });

  it('setTab is a PUSH navigation', () => {
    render('/businesses/1');
    expect(navigationType).toBe('POP');

    act(() => setTab!('ledger'));

    expect(navigationType).toBe('PUSH');
  });

  it('asking again for the tab already asked for does not reload the screen', async () => {
    const loader = vi.fn(() => ({ entity: 1 }));
    const router = createMemoryRouter(
      [
        {
          path: '/businesses/:id',
          loader,
          shouldRevalidate: shouldRevalidateEntityScreen,
          element: <Probe />,
        },
      ],
      { initialEntries: ['/businesses/1?tab=contact'] },
    );
    await act(async () => root.render(<RouterProvider router={router} />));
    expect(loader).toHaveBeenCalledTimes(1);

    // A click: the tab arrives twice before the screen renders it.
    await act(async () => {
      setTab!('ledger');
      setTab!('ledger');
    });
    // And once more after.
    await act(async () => setTab!('ledger'));

    expect(activeTab).toBe('ledger');
    expect(loader).toHaveBeenCalledTimes(1);
    act(() => router.dispose());
  });
});
