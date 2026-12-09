import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminTenantInvitationStatus } from '../../../../gql/graphql.js';
import type { AdminTenant } from '../../../../hooks/use-admin-tenants.js';
import { AdminDashboardScreen } from '../admin-dashboard.js';

const { adminTenantsState, refreshMock, sessionViewerState, useAdminTenantsMock } = vi.hoisted(
  () => {
    const state = {
      fetching: false,
      error: undefined as { message: string } | undefined,
      tenants: [] as AdminTenant[],
    };
    const refresh = vi.fn();
    return {
      adminTenantsState: state,
      refreshMock: refresh,
      sessionViewerState: {
        fetching: false,
        viewer: { isSuperAdmin: true } as { isSuperAdmin: boolean } | null,
      },
      useAdminTenantsMock: vi.fn((_options?: { pause?: boolean }) => ({ ...state, refresh })),
    };
  },
);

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

// The form has tests of its own; here it only has to report back.
vi.mock('../create-tenant.js', () => ({
  CreateTenantForm: ({ onCreated, onDone }: { onCreated?: () => void; onDone?: () => void }) => (
    <div data-testid="create-tenant-form">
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
});
