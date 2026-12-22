import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, Outlet, type RouteObject } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BreadcrumbContext } from '../../../router/types.js';
import { Breadcrumbs } from '../breadcrumbs.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Breadcrumbs', () => {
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

  const breadcrumbMock = vi.fn((params: { itemId?: string }, { data, searchParams }: BreadcrumbContext) =>
    [params.itemId, (data as { name?: string } | undefined)?.name, searchParams.get('tab')].join(
      ' / ',
    ),
  );

  const routes: RouteObject[] = [
    {
      path: '/',
      element: (
        <>
          <Breadcrumbs />
          <Outlet />
        </>
      ),
      children: [
        {
          path: 'items',
          handle: { breadcrumb: 'Items' },
          children: [
            {
              path: ':itemId',
              loader: () => ({ name: 'Item one' }),
              handle: { breadcrumb: breadcrumbMock },
              element: <p>Item page</p>,
            },
          ],
        },
      ],
    },
  ];

  async function visit(path: string) {
    const router = createMemoryRouter(routes, { initialEntries: [path] });
    await act(async () => {
      root.render(<RouterProvider router={router} />);
    });
    await vi.waitFor(() => expect(container.textContent).toContain('Item page'));
    return router;
  }

  const crumbs = () =>
    [...container.querySelectorAll('nav[aria-label="Breadcrumb"] a, [aria-current="page"]')]
      .map(el => el.textContent)
      .filter(Boolean);

  it('hands a breadcrumb function the params, the loader data and the search params', async () => {
    await visit('/items/item-1?tab=ledger');

    expect(crumbs()).toEqual(['Items', 'item-1 / Item one / ledger']);
  });

  it('follows a search-only navigation, such as a tab click', async () => {
    const router = await visit('/items/item-1?tab=ledger');

    await act(async () => {
      await router.navigate('/items/item-1?tab=balance');
    });

    expect(container.querySelector('[aria-current="page"]')?.textContent).toBe(
      'item-1 / Item one / balance',
    );
  });
});
