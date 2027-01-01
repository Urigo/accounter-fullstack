import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, type RouteObject } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TaxCategoryScreenData } from '../../components/screens/tax-categories/tax-category.js';
import { routes } from '../config.js';
import { businessTabBreadcrumb, taxCategoryTabBreadcrumb } from '../entity-tab-breadcrumbs.js';
import type { RouteHandle } from '../types.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { queryMock } = vi.hoisted(() => ({
  queryMock: vi.fn<(...args: unknown[]) => { toPromise: () => Promise<unknown> }>(),
}));

// The entity pages fetch through Relay: the same stand-in answers there, as urql's would.
vi.mock('../../relay/section-query.js', () => ({
  fetchSectionQuery: async (...args: unknown[]) =>
    ((await queryMock(...args).toPromise()) as { data: unknown }).data,
  useSectionQuery: () => [{ data: undefined, fetching: false }, vi.fn()],
}));

vi.mock('../../providers/urql.js', () => ({
  getUrqlClient: () => ({ query: queryMock }),
  canSendAuthenticatedRequests: vi.fn(),
  getBusinessScopeIds: vi.fn(),
  // The Relay environment drops its store with the urql client
  onGraphqlClientReset: vi.fn(),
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
  const { Outlet: Out } = await import('react-router');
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
  const { Outlet: Out } = await import('react-router');
  return { DashboardLayoutRoute: () => <Out /> };
});
vi.mock('../guards/auth-guards.js', () => ({
  LandingRoute: ({ children }: { children: ReactElement }) => children,
  ProtectedRoute: ({ children }: { children: ReactElement }) => children,
  SignedInRoute: ({ children }: { children: ReactElement }) => children,
  PublicOnlyGuard: ({ children }: { children: ReactElement }) => children,
}));

// The page the user clicks from in the history tests.
vi.mock('../../relay/all-charges/all-charges-screen.js', () => ({
  AllCharges: () => <p>All charges page</p>,
  preloadAllCharges: vi.fn(),
}));

// The browser's address bar is what the real check reads, and a memory router never moves it. The
// router's own current location is what the address bar would show while a navigation is loading.
const { shownRouter } = vi.hoisted(() => ({
  shownRouter: { current: undefined as { state: { location: { pathname: string; search: string } } } | undefined },
}));
vi.mock('../loaders/is-url-shown.js', () => ({
  isUrlShown: (url: URL) => {
    const { pathname, search } = shownRouter.current!.state.location;
    return url.pathname + url.search === pathname + search;
  },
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
  ((data?: TaxCategoryScreenData) => string);

describe('the entity detail routes', () => {
  // The breadcrumbs themselves are tested in entity-tab-breadcrumbs.test.ts
  it('name the open tab in their breadcrumb, not a static "Details"', () => {
    expect(taxCategoryRoute.handle.breadcrumb).toBe(taxCategoryTabBreadcrumb);
    expect(findRoute(routes, ':businessId')!.handle.breadcrumb).toBe(businessTabBreadcrumb);
  });
});

describe('the tax category full-screen ledger route', () => {
  const ledgerRoute = findRoute(routes, ':taxCategoryId/ledger')!;

  it('is registered next to the tax category page, with a static title and breadcrumb', () => {
    expect(ledgerRoute).toBeDefined();
    expect(ledgerRoute.handle).toEqual({ title: 'Tax Category Ledger', breadcrumb: 'Ledger' });
  });
});

describe('the tax category route', () => {
  describe('title', () => {
    it('is the category name', () => {
      expect(
        titleOf({
          financialEntity: { __typename: 'TaxCategory', id: 'tax-category-1', name: 'Travel' },
        } as TaxCategoryScreenData),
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

    /** Renders a memory router over these history entries, with the server answering for the id */
    async function open(
      initialEntries: string[],
      __typename: string,
      initialIndex = initialEntries.length - 1,
    ) {
      // The page fragment comes under the alias of the entity's own kind, null under the other
      const isTaxCategory = __typename === 'TaxCategory';
      const entity = { __typename, id: 'entity-1', name: 'X' };
      queryMock.mockReturnValue({
        toPromise: () =>
          Promise.resolve({
            data: {
              financialEntity: {
                ...entity,
                business: isTaxCategory ? null : entity,
                taxCategory: isTaxCategory ? entity : null,
              },
            },
          }),
      });
      const router = createMemoryRouter(routes, { initialEntries, initialIndex });
      shownRouter.current = router;
      await act(async () => {
        root.render(<RouterProvider router={router} />);
      });
      await settled();
      return router;
    }

    /** The pages are lazy chunks, so the router settles before one shows */
    const settled = () =>
      vi.waitFor(() => expect(container.textContent).toMatch(/(Business|Tax category|All charges) page/), {
        timeout: 5000,
      });

    const visit = (path: string, __typename: string) => open([path], __typename);

    const where = (router: ReturnType<typeof createMemoryRouter>) =>
      router.state.location.pathname + router.state.location.search;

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

    it('keeps the year with the ledger tab', async () => {
      const router = await visit('/businesses/entity-1?tab=ledger&year=2025&page=2', 'TaxCategory');

      expect(where(router)).toBe('/tax-categories/entity-1?tab=ledger&year=2025');
      expect(container.textContent).toContain('Tax category page');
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

    // A link click: the page being left is still the current entry while the loaders run.
    it('keeps the page the link was clicked on in the history', async () => {
      const router = await open(['/charges'], 'TaxCategory');

      await act(async () => {
        await router.navigate('/businesses/entity-1');
      });
      await settled();
      expect(where(router)).toBe('/tax-categories/entity-1');

      await act(async () => {
        await router.navigate(-1);
      });
      await settled();
      expect(where(router)).toBe('/charges');
    });

    // A direct load or reload: the redirecting URL is the current entry, and Back must not return to it.
    it('does not leave the redirecting URL in the history after a direct load', async () => {
      const router = await open(['/charges', '/businesses/entity-1'], 'TaxCategory');
      expect(where(router)).toBe('/tax-categories/entity-1');

      await act(async () => {
        await router.navigate(-1);
      });
      await settled();
      expect(where(router)).toBe('/charges');
    });
  });
});
