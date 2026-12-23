import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UnsavedChangesBlocker } from '../../components/layout/unsaved-changes-blocker.js';
import {
  answerUnsavedChanges,
  unsavedChangesDialog,
  unsavedChangesQuestion,
} from '../../test-utils/unsaved-changes-dialog.js';
import { askToDiscardChanges, useUnsavedChangesGuard } from '../use-unsaved-changes-guard.js';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const PAGE = '/report';
const MESSAGE = 'Discard your changes?';

let container: HTMLDivElement;
let root: Root;
let router: ReturnType<typeof createMemoryRouter>;

function Page({ unsaved }: { unsaved: boolean | (() => boolean) }): ReactElement {
  useUnsavedChangesGuard(unsaved, MESSAGE);
  return <p>report</p>;
}

function Form({ unsaved, message }: { unsaved: boolean; message: string }): ReactElement {
  useUnsavedChangesGuard(unsaved, message);
  return <form />;
}

/** Two guarded forms on one page, as a business's tabs are */
async function renderForms(first: boolean, second: boolean): Promise<void> {
  router = createMemoryRouter(
    [
      {
        path: PAGE,
        element: (
          <>
            <UnsavedChangesBlocker />
            <Form unsaved={first} message="first" />
            <Form unsaved={second} message="second" />
          </>
        ),
      },
      { path: '/other', element: <p>other page</p> },
    ],
    { initialEntries: [PAGE] },
  );
  await act(async () => root.render(<RouterProvider router={router} />));
}

async function renderPage(unsaved: boolean | (() => boolean)): Promise<void> {
  router = createMemoryRouter(
    [
      {
        path: PAGE,
        element: (
          <>
            <UnsavedChangesBlocker />
            <Page unsaved={unsaved} />
          </>
        ),
      },
      { path: '/other', element: <p>other page</p> },
      { path: '/third', element: <p>third page</p> },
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
    await navigate('/other');
    expect(unsavedChangesQuestion()).toBe(MESSAGE);
    await answerUnsavedChanges(false);
    expect(unsavedChangesDialog()).toBeNull();
    expect(router.state.location.pathname).toBe(PAGE);

    await navigate('/other');
    expect(unsavedChangesQuestion()).toBe(MESSAGE);
    await answerUnsavedChanges(true);
    expect(unsavedChangesDialog()).toBeNull();
    expect(router.state.location.pathname).toBe('/other');
  });

  it('leaves without asking when nothing is unsaved', async () => {
    await renderPage(false);
    await navigate('/other');
    expect(unsavedChangesDialog()).toBeNull();
    expect(router.state.location.pathname).toBe('/other');
  });

  it('does not ask for a search-param change on the same page', async () => {
    await renderPage(true);
    await navigate(`${PAGE}?from=2025-01-01`);
    expect(unsavedChangesDialog()).toBeNull();
    expect(router.state.location.search).toBe('?from=2025-01-01');
  });

  it('asks before switching tabs, which unmounts the tab and its form', async () => {
    router = createMemoryRouter(
      [
        {
          path: PAGE,
          element: (
            <>
              <UnsavedChangesBlocker />
              <Page unsaved />
            </>
          ),
        },
      ],
      { initialEntries: [`${PAGE}?tab=contact&year=2025`] },
    );
    await act(async () => root.render(<RouterProvider router={router} />));
    await navigate(`${PAGE}?tab=config&year=2025`);
    expect(unsavedChangesQuestion()).toBe(MESSAGE);
    await answerUnsavedChanges(false);
    expect(router.state.location.search).toBe('?tab=contact&year=2025');

    await navigate(`${PAGE}?tab=contact&year=2024`);
    expect(unsavedChangesDialog()).toBeNull();
    expect(router.state.location.search).toBe('?tab=contact&year=2024');
  });

  it('reads a function at the moment of leaving', async () => {
    let unsaved = false;
    await renderPage(() => unsaved);
    unsaved = true;
    await navigate('/other');
    expect(unsavedChangesQuestion()).toBe(MESSAGE);
    await answerUnsavedChanges(false);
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

  it('guards a form that is not the last one mounted on the page', async () => {
    // The router consults only its newest blocker, which here belongs to the clean form
    await renderForms(true, false);
    await navigate('/other');
    expect(unsavedChangesQuestion()).toBe('first');
    await answerUnsavedChanges(false);
    expect(router.state.location.pathname).toBe(PAGE);
  });

  it('asks once, generically, when several forms on the page are unsaved', async () => {
    await renderForms(true, true);
    await navigate('/other');
    expect(unsavedChangesQuestion()).toBe(
      'You have unsaved changes on this page. Discard them and leave?',
    );
    await answerUnsavedChanges(true);
    expect(router.state.location.pathname).toBe('/other');
  });

  it('stays when the dialog is dismissed with Escape', async () => {
    await renderPage(true);
    await navigate('/other');
    expect(unsavedChangesDialog()).not.toBeNull();
    await act(async () => {
      unsavedChangesDialog()!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });
    expect(unsavedChangesDialog()).toBeNull();
    expect(router.state.location.pathname).toBe(PAGE);
  });

  it("asks a screen's own question in the same dialog", async () => {
    await renderPage(true);
    let discard: boolean | undefined;
    await act(async () => {
      void askToDiscardChanges('Switch year?').then(answer => {
        discard = answer;
      });
    });
    expect(unsavedChangesQuestion()).toBe('Switch year?');
    await answerUnsavedChanges(true);
    expect(discard).toBe(true);
  });

  it('answers the newest navigation when another one arrives while the dialog is open', async () => {
    // As a second Back press does: the browser's own buttons get past the modal
    await renderPage(true);
    await navigate('/other');
    expect(unsavedChangesQuestion()).toBe(MESSAGE);
    await navigate('/third');
    expect(unsavedChangesQuestion()).toBe(MESSAGE);
    await answerUnsavedChanges(true);
    expect(unsavedChangesDialog()).toBeNull();
    expect(router.state.location.pathname).toBe('/third');
  });

  it('stays on the page when the newest navigation is declined', async () => {
    await renderPage(true);
    await navigate('/other');
    await navigate('/third');
    await answerUnsavedChanges(false);
    expect(router.state.location.pathname).toBe(PAGE);
    // Still guarded afterwards
    await navigate('/other');
    expect(unsavedChangesQuestion()).toBe(MESSAGE);
  });

  it('answers an open question "stay" when the dialog unmounts, and does not show it again', async () => {
    await renderPage(true);
    let discard: boolean | undefined;
    await act(async () => {
      void askToDiscardChanges('Switch year?').then(answer => {
        discard = answer;
      });
    });
    expect(unsavedChangesQuestion()).toBe('Switch year?');

    act(() => root.unmount());
    await act(async () => {});
    expect(discard).toBe(false);

    root = createRoot(container);
    await renderPage(true);
    expect(unsavedChangesDialog()).toBeNull();
  });

  it("falls back to the browser's confirm with no dialog mounted", async () => {
    const confirmMock = vi.fn<(message?: string) => boolean>().mockReturnValue(true);
    // The test DOM has no `window.confirm`
    Object.defineProperty(window, 'confirm', {
      value: confirmMock,
      configurable: true,
      writable: true,
    });
    await expect(askToDiscardChanges('Switch year?')).resolves.toBe(true);
    expect(confirmMock).toHaveBeenCalledExactlyOnceWith('Switch year?');
  });

  it('stops asking once the page is gone', async () => {
    await renderPage(true);
    act(() => root.unmount());
    expect(fireBeforeUnload().defaultPrevented).toBe(false);
    root = createRoot(container);
  });
});
