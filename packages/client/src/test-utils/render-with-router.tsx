import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach } from 'vitest';

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

export interface RenderWithRouterOptions {
  /** The router's history, as `MemoryRouter` takes it. Defaults to `['/']`. */
  initialEntries?: string[];
}

export interface RenderWithRouterResult {
  /** The element the tree renders into, attached to `document.body` */
  container: HTMLDivElement;
  /** Renders another element in the same router, which keeps its location */
  rerender: (element: ReactElement) => void;
  /** Unmounts the tree and detaches the container. Runs after every test anyway. */
  unmount: () => void;
}

const mounted = new Set<{ root: Root; container: HTMLDivElement }>();

function unmountOne(entry: { root: Root; container: HTMLDivElement }): void {
  if (!mounted.delete(entry)) {
    return;
  }
  act(() => entry.root.unmount());
  entry.container.remove();
}

// Registered on import, in the importing test file: every tree rendered in a test is unmounted
// after it, so a test file needs no `beforeEach`/`afterEach` of its own for the harness.
afterEach(() => {
  for (const entry of mounted) {
    unmountOne(entry);
  }
});

/**
 * Renders an element inside a `MemoryRouter`, in a fresh container attached to the document, and
 * flushes the render with `act`. The tree is unmounted after the test.
 *
 * For components that render router links or read the location, but need no data router (no
 * loaders, no `useLoaderData`).
 */
export function renderWithRouter(
  element: ReactElement,
  { initialEntries }: RenderWithRouterOptions = {},
): RenderWithRouterResult {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const entry = { root, container };
  mounted.add(entry);

  const render = (next: ReactElement): void => {
    act(() => root.render(<MemoryRouter initialEntries={initialEntries}>{next}</MemoryRouter>));
  };
  render(element);

  return { container, rerender: render, unmount: () => unmountOne(entry) };
}
