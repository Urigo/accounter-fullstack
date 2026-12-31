import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reloadForNewVersion, reloadWithFreshFiles } from '../../lib/stale-chunk-reload.js';
import { ErrorBoundary } from '../error-boundary.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../../lib/stale-chunk-reload.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../lib/stale-chunk-reload.js')>()),
  reloadForNewVersion: vi.fn<() => boolean>(() => true),
  reloadWithFreshFiles: vi.fn<() => Promise<void>>(async () => undefined),
}));

describe('ErrorBoundary', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    vi.mocked(reloadForNewVersion).mockClear();
    // React Router logs the error it hands to the error element.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  async function renderThrowing(error: Error) {
    function Thrower(): never {
      throw error;
    }
    const router = createMemoryRouter(
      [{ path: '/', element: <Thrower />, errorElement: <ErrorBoundary /> }],
      { initialEntries: ['/'] },
    );
    await act(async () => {
      root.render(<RouterProvider router={router} />);
    });
  }

  it('reloads for a screen chunk that failed to load, a tab older than the deploy', async () => {
    await renderThrowing(
      new TypeError(
        'Failed to fetch dynamically imported module: https://www.accounter.tax/assets/x-1.js',
      ),
    );

    expect(container.textContent).toContain('New Version Available');
    expect(container.textContent).not.toContain('Unexpected Error');
    expect(reloadForNewVersion).toHaveBeenCalledTimes(1);

    act(() => container.querySelector('button')?.click());
    expect(reloadWithFreshFiles).toHaveBeenCalledTimes(1);
  });

  it('shows the generic error, without reloading, for any other error', async () => {
    await renderThrowing(new Error('Cannot read properties of undefined'));

    expect(container.textContent).toContain('Unexpected Error');
    expect(reloadForNewVersion).not.toHaveBeenCalled();
  });
});
