import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TaxCategoryScreenQuery } from '../../gql/graphql.js';
import { routes } from '../config.js';
import type { RouteHandle } from '../types.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { queryMock } = vi.hoisted(() => ({
  queryMock: vi.fn<(...args: unknown[]) => { toPromise: () => Promise<unknown> }>(),
}));

vi.mock('../../providers/urql.js', () => ({
  getUrqlClient: () => ({ query: queryMock }),
  canSendAuthenticatedRequests: vi.fn(),
  getBusinessScopeIds: vi.fn(),
}));

// The screens read their data from the route loaders; their own query is paused then, and there is
// no urql Provider to run it against.
vi.mock('urql', async importOriginal => ({
  ...(await importOriginal<typeof import('urql')>()),
  useQuery: () => [{ data: undefined, fetching: false }, vi.fn()],
}));

// The layouts and guards bring the app's providers, auth and shell. The route tree, its loaders,
// its error boundaries and `DocumentTitle` are the parts under test, so only these are stood in for.
vi.mock('../layouts/root-layout.js', async () => {
  const { DocumentTitle: Title } = await import('../../components/layout/document-title.js');
  const { Outlet: Out } = await import('react-router-dom');
  return {
    RootLayout: () => (
      <>
        <Title />
        <Out />
      </>
    ),
  };
});
vi.mock('../layouts/dashboard-layout.js', async () => {
  const { Outlet: Out } = await import('react-router-dom');
  return { DashboardLayoutRoute: () => <Out /> };
});
vi.mock('../guards/auth-guards.js', () => ({
  LandingRoute: ({ children }: { children: ReactElement }) => children,
  ProtectedRoute: ({ children }: { children: ReactElement }) => children,
  PublicOnlyGuard: ({ children }: { children: ReactElement }) => children,
}));

// The pages have their own tests; here only which one the router lands on matters.
vi.mock('../../components/business/index.js', () => ({
  default: () => <p>Business page</p>,
}));
vi.mock('../../components/tax-category/index.js', () => ({
  TaxCategoryPage: () => <p>Tax category page</p>,
}));

function findRoute(tree: RouteObject[], path: string): RouteObject | undefined {
  for (const route of tree) {
    if (route.path === path) return route;
    const found = findRoute(route.children ?? [], path);
    if (found) return found;
  }
  return undefined;
}

const taxCategoryRoute = findRoute(routes, ':taxCategoryId')!;
const titleOf = taxCategoryRoute.handle.title as NonNullable<RouteHandle['title']> &
  ((data?: TaxCategoryScreenQuery) => string);

describe('the tax category route', () => {
  describe('title', () => {
    it('is the category name', () => {
      expect(
        titleOf({
          financialEntity: { __typename: 'TaxCategory', id: 'tax-category-1', name: 'Travel' },
        } as TaxCategoryScreenQuery),
      ).toBe('Travel');
    });

    // `useMatches` still lists a route whose loader threw, with `data` undefined.
    it('falls back to a generic one when there is no loader data', () => {
      expect(titleOf(undefined)).toBe('Tax Category');
    });
  });

  describe('when its loader throws', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
      container = document.createElement('div');
      document.body.append(container);
      root = createRoot(container);
      queryMock.mockReset();
      // The error boundary logs what it catches
      vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
      act(() => root.unmount());
      container.remove();
      vi.restoreAllMocks();
    });

    async function visit(path: string): Promise<void> {
      const router = createMemoryRouter(routes, { initialEntries: [path] });
      await act(async () => {
        root.render(<RouterProvider router={router} />);
      });
      await vi.waitFor(() => expect(container.textContent).not.toBe(''));
    }

    it('shows the not found page, not the root error page, for a missing tax category', async () => {
      queryMock.mockReturnValue({
        toPromise: () => Promise.resolve({ data: { financialEntity: null } }),
      });

      await visit('/tax-categories/missing');

      expect(container.textContent).toContain('Page Not Found');
      expect(document.title).not.toContain('TypeError');
    });

    it('shows the error page for a failed request', async () => {
      queryMock.mockReturnValue({
        toPromise: () => Promise.reject(new Error('offline')),
      });

      await visit('/tax-categories/tax-category-1');

      expect(container.textContent).not.toContain('Page Not Found');
      expect(container.textContent).toContain('offline');
    });
  });

  describe('when the id belongs to the other kind of financial entity', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
      container = document.createElement('div');
      document.body.append(container);
      root = createRoot(container);
      queryMock.mockReset();
    });

    afterEach(() => {
      act(() => root.unmount());
      container.remove();
    });

    /** Opens `path` with the server answering that the id is of this type; returns the router */
    async function visit(path: string, __typename: string) {
      queryMock.mockReturnValue({
        toPromise: () =>
          Promise.resolve({ data: { financialEntity: { __typename, id: 'entity-1', name: 'X' } } }),
      });
      const router = createMemoryRouter(routes, { initialEntries: [path] });
      await act(async () => {
        root.render(<RouterProvider router={router} />);
      });
      // The page is a lazy chunk, so the router settles before it shows
      await vi.waitFor(() => expect(container.textContent).toMatch(/(Business|Tax category) page/));
      return router;
    }

    it('sends a tax category opened as a business to the tax category page', async () => {
      const router = await visit('/businesses/entity-1?tab=contact', 'TaxCategory');

      expect(router.state.location.pathname).toBe('/tax-categories/entity-1');
      // A tax category has no `contact` tab
      expect(router.state.location.search).toBe('');
      expect(container.textContent).toContain('Tax category page');
    });

    it('keeps the tab when the tax category page has it', async () => {
      const router = await visit('/businesses/entity-1?tab=details', 'TaxCategory');

      expect(router.state.location.pathname + router.state.location.search).toBe(
        '/tax-categories/entity-1?tab=details',
      );
    });

    it('sends a business opened as a tax category to the business page', async () => {
      const router = await visit('/tax-categories/entity-1', 'LtdFinancialEntity');

      expect(router.state.location.pathname).toBe('/businesses/entity-1');
      expect(container.textContent).toContain('Business page');
    });

    it('keeps a business on the business page', async () => {
      const router = await visit('/businesses/entity-1?tab=contact', 'LtdFinancialEntity');

      expect(router.state.location.pathname + router.state.location.search).toBe(
        '/businesses/entity-1?tab=contact',
      );
      expect(container.textContent).toContain('Business page');
    });

    // The redirect replaces its entry, so Back does not return to the URL that redirected.
    it('leaves the redirecting URL out of the history', async () => {
      const router = await visit('/businesses/entity-1', 'TaxCategory');

      expect(router.state.historyAction).toBe('REPLACE');
    });
  });
});
