import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useUnsavedChangesGuard } from '../use-unsaved-changes-guard.js';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const PAGE = '/report';
const MESSAGE = 'Discard your changes?';

let container: HTMLDivElement;
let root: Root;
let router: ReturnType<typeof createMemoryRouter>;
let confirmMock: ReturnType<typeof vi.fn<(message?: string) => boolean>>;

function Page({ unsaved }: { unsaved: boolean | (() => boolean) }): ReactElement {
  useUnsavedChangesGuard(unsaved, MESSAGE);
  return <p>report</p>;
}

async function renderPage(unsaved: boolean | (() => boolean)): Promise<void> {
  router = createMemoryRouter(
    [
      { path: PAGE, element: <Page unsaved={unsaved} /> },
      { path: '/other', element: <p>other page</p> },
    ],
    { initialEntries: [PAGE] },
  );
  await act(async () => root.render(<RouterProvider router={router} />));
}

async function navigate(to: string): Promise<void> {
  await act(async () => {
    await router.navigate(to);
  });
}

function fireBeforeUnload(): Event {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event;
}

beforeEach(() => {
  confirmMock = vi.fn<(message?: string) => boolean>();
  // The test DOM has no `window.confirm`
  Object.defineProperty(window, 'confirm', {
    value: confirmMock,
    configurable: true,
    writable: true,
  });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('useUnsavedChangesGuard', () => {
  it('asks before leaving with unsaved changes, and stays when declined', async () => {
    await renderPage(true);
    confirmMock.mockReturnValue(false);
    await navigate('/other');
    expect(confirmMock).toHaveBeenCalledExactlyOnceWith(MESSAGE);
    expect(router.state.location.pathname).toBe(PAGE);

    confirmMock.mockReturnValue(true);
    await navigate('/other');
    expect(confirmMock).toHaveBeenCalledTimes(2);
    expect(router.state.location.pathname).toBe('/other');
  });

  it('leaves without asking when nothing is unsaved', async () => {
    await renderPage(false);
    await navigate('/other');
    expect(confirmMock).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe('/other');
  });

  it('does not ask for a search-param change on the same page', async () => {
    await renderPage(true);
    await navigate(`${PAGE}?from=2025-01-01`);
    expect(confirmMock).not.toHaveBeenCalled();
    expect(router.state.location.search).toBe('?from=2025-01-01');
  });

  it('reads a function at the moment of leaving', async () => {
    let unsaved = false;
    await renderPage(() => unsaved);
    unsaved = true;
    confirmMock.mockReturnValue(false);
    await navigate('/other');
    expect(confirmMock).toHaveBeenCalledTimes(1);
    expect(router.state.location.pathname).toBe(PAGE);
    expect(fireBeforeUnload().defaultPrevented).toBe(true);

    unsaved = false;
    expect(fireBeforeUnload().defaultPrevented).toBe(false);
  });

  it('has the browser ask before a reload or closing the tab only while changes are unsaved', async () => {
    await renderPage(true);
    expect(fireBeforeUnload().defaultPrevented).toBe(true);
    act(() => root.unmount());
    root = createRoot(container);

    await renderPage(false);
    expect(fireBeforeUnload().defaultPrevented).toBe(false);
  });

  it('stops asking once the page is gone', async () => {
    await renderPage(true);
    act(() => root.unmount());
    expect(fireBeforeUnload().defaultPrevented).toBe(false);
    root = createRoot(container);
  });
});
