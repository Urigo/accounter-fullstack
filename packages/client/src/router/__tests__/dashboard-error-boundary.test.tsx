import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../config.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { queryMock, layout } = vi.hoisted(() => ({
  queryMock: vi.fn<(...args: unknown[]) => { toPromise: () => Promise<unknown> }>(),
  layout: { throws: false },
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

// The layouts and guards bring the app's providers, auth and shell. The route tree, its loaders and
// its error boundaries are the parts under test. The dashboard stand-in keeps the shape that
// matters: a sidebar that must stay mounted, and a content area that holds the outlet.
vi.mock('../layouts/root-layout.js', async () => {
  const { Outlet: Out } = await import('react-router');
  return { RootLayout: () => <Out /> };
});
vi.mock('../layouts/dashboard-layout.js', async () => {
  const { Outlet: Out } = await import('react-router');
  return {
    DashboardLayoutRoute: () => {
      if (layout.throws) {
        throw new Error('the layout broke');
      }
      return (
        <div data-testid="shell">
          <nav data-testid="sidebar">Sidebar</nav>
          <section data-testid="content">
            <Out />
          </section>
        </div>
      );
    },
  };
});
vi.mock('../guards/auth-guards.js', () => ({
  LandingRoute: ({ children }: { children: ReactElement }) => children,
  ProtectedRoute: ({ children }: { children: ReactElement }) => children,
  SignedInRoute: ({ children }: { children: ReactElement }) => children,
  PublicOnlyGuard: ({ children }: { children: ReactElement }) => children,
}));

// The pages have their own tests; here only whether one renders matters.
vi.mock('../../components/business/index.js', () => ({
  default: () => <p>Business page</p>,
}));
vi.mock('../../components/tax-category/index.js', () => ({
  TaxCategoryPage: () => <p>Tax category page</p>,
}));

describe('dashboard error boundaries', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    queryMock.mockReset();
    layout.throws = false;
    // The error boundaries log what they catch
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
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
    await vi.waitFor(() => expect(container.textContent).toMatch(/Error|Page Not Found/));
  }

  const byTestId = (id: string) => container.querySelector(`[data-testid="${id}"]`);

  function answer(data: unknown): void {
    queryMock.mockReturnValue({ toPromise: () => Promise.resolve({ data }) });
  }

  describe.each([
    { page: 'business', path: '/businesses/missing', missing: { financialEntity: null } },
    { page: 'tax category', path: '/tax-categories/missing', missing: { financialEntity: null } },
    { page: 'charge', path: '/charges/missing', missing: { charge: null } },
  ])('on the $page page', ({ path, missing }) => {
    it('shows a missing entity as not found inside the dashboard shell', async () => {
      answer(missing);

      await visit(path);

      expect(byTestId('sidebar')).not.toBeNull();
      expect(byTestId('content')?.textContent).toContain('Page Not Found');
    });

    it('shows a failed request inside the dashboard shell', async () => {
      queryMock.mockReturnValue({ toPromise: () => Promise.reject(new Error('offline')) });

      await visit(path);

      expect(byTestId('sidebar')).not.toBeNull();
      const content = byTestId('content')?.textContent;
      expect(content).toContain('Unexpected Error');
      expect(content).toContain('offline');
    });
  });

  it('fits the error into the content area instead of filling the screen', async () => {
    answer({ financialEntity: null });

    await visit('/businesses/missing');

    expect(byTestId('content')?.querySelector('.min-h-screen')).toBeNull();
  });

  it('still replaces the whole shell when the layout itself fails', async () => {
    layout.throws = true;

    // A page with no loader: the layout's own error is the only one
    await visit('/tags');

    expect(byTestId('shell')).toBeNull();
    expect(container.textContent).toContain('Unexpected Error');
    expect(container.textContent).toContain('the layout broke');
    expect(container.querySelector('.min-h-screen')).not.toBeNull();
  });
});
