import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, Outlet, type RouteObject } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DocumentTitle } from '../document-title.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('DocumentTitle', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    document.title = '';
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const routes: RouteObject[] = [
    {
      path: '/',
      element: (
        <>
          <DocumentTitle />
          <Outlet />
        </>
      ),
      children: [
        { path: 'items', handle: { title: 'All Items' }, element: null },
        {
          path: 'items/:itemId',
          loader: ({ params }) => ({ name: `Item ${params.itemId}` }),
          handle: { title: (data?: { name?: string }) => data?.name ?? 'Item' },
          element: null,
        },
        { path: 'untitled', element: null },
      ],
    },
  ];

  it('follows the current route: a fixed title, one built from loader data, or none', async () => {
    const router = createMemoryRouter(routes, { initialEntries: ['/items'] });
    await act(async () => {
      root.render(<RouterProvider router={router} />);
    });
    await vi.waitFor(() => expect(document.title).toBe('All Items - Accounter'));

    await act(async () => {
      await router.navigate('/items/7');
    });
    expect(document.title).toBe('Item 7 - Accounter');

    await act(async () => {
      await router.navigate('/untitled');
    });
    expect(document.title).toBe('Accounter');
  });
});
