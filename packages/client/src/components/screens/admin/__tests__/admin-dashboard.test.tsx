import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminTenantInvitationStatus } from '../../../../gql/graphql.js';
import type { AdminTenant } from '../../../../hooks/use-admin-tenants.js';
import { AdminDashboardScreen } from '../admin-dashboard.js';
import type { AdminWorkspaceRequest } from '../workspace-requests.js';

const {
  adminTenantsState,
  refreshMock,
  sessionViewerState,
  useAdminTenantsMock,
  requestsState,
  refetchRequestsMock,
  useSectionQueryMock,
} = vi.hoisted(() => {
  const state = {
    fetching: false,
    error: undefined as { message: string } | undefined,
    tenants: [] as AdminTenant[],
  };
  const refresh = vi.fn();
  const requests = {
    fetching: false,
    error: undefined as Error | undefined,
    requests: [] as AdminWorkspaceRequest[],
  };
  const refetchRequests = vi.fn<() => Promise<void>>(async () => {});
  return {
    adminTenantsState: state,
    refreshMock: refresh,
    sessionViewerState: {
      fetching: false,
      viewer: { isSuperAdmin: true } as { isSuperAdmin: boolean } | null,
    },
    useAdminTenantsMock: vi.fn((_options?: { pause?: boolean }) => ({ ...state, refresh })),
    requestsState: requests,
    refetchRequestsMock: refetchRequests,
    useSectionQueryMock: vi.fn(
      (_query: unknown, _variables: unknown, _options?: { pause?: boolean; quiet?: boolean }) => [
        {
          data: requests.error ? undefined : { adminWorkspaceRequests: requests.requests },
          fetching: requests.fetching,
          error: requests.error,
        },
        refetchRequests,
      ],
    ),
  };
});

vi.mock('../../../../relay/section-query.js', () => ({ useSectionQuery: useSectionQueryMock }));

vi.mock('../../../../hooks/use-admin-tenants.js', () => ({
  useAdminTenants: useAdminTenantsMock,
}));

vi.mock('../../../../hooks/use-viewer.js', () => ({
  useSessionViewer: () => ({
    fetching: sessionViewerState.fetching,
    error: undefined,
    viewer: sessionViewerState.viewer,
  }),
}));

// The list has tests of its own too.
vi.mock('../../../../hooks/use-decline-workspace-request.js', () => ({
  useDeclineWorkspaceRequest: () => ({
    fetching: false,
    error: undefined,
    declineWorkspaceRequest: vi.fn(),
  }),
}));

// The form has tests of its own; here it only has to say what it was given and report back.
vi.mock('../create-tenant.js', () => ({
  CreateTenantForm: ({
    request,
    onCreated,
    onDone,
  }: {
    request?: { id: string } | null;
    onCreated?: () => void;
    onDone?: () => void;
  }) => (
    <div data-testid="create-tenant-form" data-request-id={request?.id ?? ''}>
      <button type="button" onClick={() => onCreated?.()}>
        stub-create
      </button>
      <button type="button" onClick={() => onDone?.()}>
        stub-done
      </button>
    </div>
  ),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const ACME: AdminTenant = {
  id: '00000000-0000-0000-0000-00000000000a',
  name: 'Acme Ltd',
  countryCode: 'ISR',
  registrationDate: '2024-03-01',
  createdAt: '2026-11-01T10:00:00.000Z' as unknown as Date,
  memberCount: 2,
  pendingInvitationCount: 1,
  viewerIsMember: true,
  latestInvitation: {
    id: '00000000-0000-0000-0000-0000000000f1',
    email: 'owner@acme.example',
    roleId: 'business_owner',
    status: AdminTenantInvitationStatus.Pending,
    createdAt: '2026-11-01T10:00:00.000Z' as unknown as Date,
    expiresAt: '2026-11-08T10:00:00.000Z' as unknown as Date,
  },
};

const GLOBEX: AdminTenant = {
  id: '00000000-0000-0000-0000-00000000000b',
  name: 'Globex',
  countryCode: 'USA',
  registrationDate: null,
  createdAt: '2025-01-01T10:00:00.000Z' as unknown as Date,
  memberCount: 1,
  pendingInvitationCount: 0,
  viewerIsMember: false,
  latestInvitation: null,
};

const EXAMPLE_REQUEST: AdminWorkspaceRequest = {
  id: '00000000-0000-0000-0000-0000000000a1',
  email: 'founder@example.com',
  companyName: 'Example Ltd.',
  companyNumber: '515555555',
  banks: 'Bank Hapoalim, Isracard',
  accountant: null,
  note: null,
  createdAt: '2026-12-20T10:00:00.000Z',
};

const OTHER_REQUEST: AdminWorkspaceRequest = {
  ...EXAMPLE_REQUEST,
  id: '00000000-0000-0000-0000-0000000000a2',
  email: 'owner@other.example',
  companyName: 'Other Inc.',
};

async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await Promise.resolve();
    await new Promise(resolve => setTimeout(resolve, 0));
  }
}

/** Sets a React-controlled input's value the way typing would. */
function typeInto(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function buttonByText(text: string): HTMLButtonElement | undefined {
  return Array.from(document.body.querySelectorAll('button')).find(
    button => button.textContent?.trim() === text,
  );
}

describe('AdminDashboardScreen', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    sessionViewerState.fetching = false;
    sessionViewerState.viewer = { isSuperAdmin: true };
    adminTenantsState.fetching = false;
    adminTenantsState.error = undefined;
    adminTenantsState.tenants = [ACME, GLOBEX];
    requestsState.fetching = false;
    requestsState.error = undefined;
    requestsState.requests = [];
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  async function render(initialEntry = '/admin'): Promise<void> {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={[initialEntry]}>
          <AdminDashboardScreen />
        </MemoryRouter>,
      );
      await settle();
    });
  }

  async function click(button: HTMLElement | undefined): Promise<void> {
    if (!button) throw new Error('button not found');
    await act(async () => {
      button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle();
    });
  }

  it('refuses the screen, and does not ask for tenants, for a caller who is not a super-admin', async () => {
    sessionViewerState.viewer = { isSuperAdmin: false };
    await render();

    expect(container.textContent).toContain('Super-admin access required');
    expect(container.querySelector('table')).toBeNull();
    expect(useAdminTenantsMock).toHaveBeenCalledWith({ pause: true });
    // Nor for the workspace requests.
    expect(useSectionQueryMock.mock.calls.every(([, , options]) => options?.pause === true)).toBe(
      true,
    );
  });

  it('lists every tenant with its country, members and latest invitation', async () => {
    await render();

    expect(useAdminTenantsMock).toHaveBeenCalledWith({ pause: false });
    const rows = container.querySelectorAll('[data-testid="admin-tenant-row"]');
    expect(rows).toHaveLength(2);

    const [acme, globex] = Array.from(rows).map(row => row.textContent ?? '');
    expect(acme).toContain('Acme Ltd');
    expect(acme).toContain('Member');
    expect(acme).toContain('Israel');
    expect(acme).toContain('01/03/2024');
    expect(acme).toContain('+1 invited');
    expect(acme).toContain('owner@acme.example');
    expect(acme).toContain('Pending');

    expect(globex).toContain('Globex');
    expect(globex).not.toContain('Member');
    expect(globex).toContain('—');
    expect(container.querySelector('[data-testid="admin-tenant-count"]')?.textContent).toBe(
      '2 tenants',
    );
  });

  it('filters by name, id or invited email', async () => {
    await render();

    const search = container.querySelector<HTMLInputElement>('input[aria-label="Search tenants"]');
    await act(async () => {
      typeInto(search!, 'acme.example');
      await settle();
    });

    const rows = container.querySelectorAll('[data-testid="admin-tenant-row"]');
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain('Acme Ltd');
    expect(container.querySelector('[data-testid="admin-tenant-count"]')?.textContent).toBe(
      '1 of 2 tenants',
    );
  });

  it('says so when there are no tenants', async () => {
    adminTenantsState.tenants = [];
    await render();

    expect(container.textContent).toContain('No tenants yet.');
  });

  it('shows a failed load', async () => {
    adminTenantsState.error = { message: 'Super-admin access required' };
    await render();

    expect(container.textContent).toContain('Could not load tenants');
  });

  it('creates a tenant from a dialog and reads the list again', async () => {
    await render();
    expect(document.body.querySelector('[data-testid="create-tenant-form"]')).toBeNull();

    await click(buttonByText('Create tenant'));
    expect(document.body.querySelector('[data-testid="create-tenant-form"]')).not.toBeNull();

    await click(buttonByText('stub-create'));
    expect(refreshMock).toHaveBeenCalledOnce();

    await click(buttonByText('stub-done'));
    expect(document.body.querySelector('[data-testid="create-tenant-form"]')).toBeNull();
  });

  it('opens the create dialog straight from a link', async () => {
    await render('/admin?create=1');

    expect(document.body.querySelector('[data-testid="create-tenant-form"]')).not.toBeNull();
  });

  it('counts the open requests on their tab, and shows none when there are none', async () => {
    await render();
    expect(container.querySelector('[data-testid="workspace-request-count"]')).toBeNull();
    act(() => root.unmount());
    root = createRoot(container);

    requestsState.requests = [EXAMPLE_REQUEST, OTHER_REQUEST];
    await render();

    const count = container.querySelector('[data-testid="workspace-request-count"]');
    expect(count?.textContent).toBe('2');
    expect(count?.getAttribute('aria-label')).toBe('2 open requests');
    // The tenants stay the first thing shown.
    expect(container.querySelectorAll('[data-testid="admin-tenant-row"]')).toHaveLength(2);
    expect(container.querySelector('[data-testid="workspace-request-row"]')).toBeNull();
    expect(useSectionQueryMock).toHaveBeenCalledWith(
      expect.anything(),
      {},
      { pause: false, quiet: true },
    );
  });

  it('opens the requests from their tab', async () => {
    requestsState.requests = [EXAMPLE_REQUEST];
    await render();

    const tab = container.querySelector<HTMLElement>('[data-testid="workspace-requests-tab"]');
    await act(async () => {
      // Radix tabs change on mouse down, not on click.
      tab?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
      await settle();
    });

    expect(container.querySelectorAll('[data-testid="workspace-request-row"]')).toHaveLength(1);
    expect(container.querySelector('[data-testid="admin-tenant-row"]')).toBeNull();
  });

  it('approves a request in the create-tenant form, then reads both lists again', async () => {
    requestsState.requests = [EXAMPLE_REQUEST, OTHER_REQUEST];
    await render('/admin?tab=requests');

    const rows = container.querySelectorAll('[data-testid="workspace-request-row"]');
    expect(rows).toHaveLength(2);
    await click(
      Array.from(rows[1].querySelectorAll('button')).find(
        button => button.textContent?.trim() === 'Approve',
      ),
    );

    const form = document.body.querySelector('[data-testid="create-tenant-form"]');
    expect(form?.getAttribute('data-request-id')).toBe(OTHER_REQUEST.id);
    expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain(
      'Approve request',
    );

    await click(buttonByText('stub-create'));
    expect(refreshMock).toHaveBeenCalledOnce();
    expect(refetchRequestsMock).toHaveBeenCalledOnce();

    await click(buttonByText('stub-done'));
    expect(document.body.querySelector('[data-testid="create-tenant-form"]')).toBeNull();

    // The next plain "Create tenant" starts empty, not from the request just approved.
    await click(buttonByText('Create tenant'));
    expect(
      document.body
        .querySelector('[data-testid="create-tenant-form"]')
        ?.getAttribute('data-request-id'),
    ).toBe('');
  });

  it('shows a failed load of the requests in their tab, with the tenants untouched', async () => {
    requestsState.error = new Error('Super-admin access required');
    await render('/admin?tab=requests');

    expect(container.textContent).toContain('Could not load requests');
    expect(container.textContent).not.toContain('Could not load tenants');
  });
});
