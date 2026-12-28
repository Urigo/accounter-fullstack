// @vitest-environment happy-dom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserContext, type UserInfo } from '../../providers/index.js';
import type { SessionState } from '../../providers/user-context.js';
import { ROUTES } from '../../router/routes.js';
import { UserNav } from '../layout/user-nav.js';

const { useAuth0Mock, logoutMock } = vi.hoisted(() => ({
  useAuth0Mock: vi.fn(),
  logoutMock: vi.fn(),
}));

vi.mock('@auth0/auth0-react', () => ({
  useAuth0: useAuth0Mock,
}));

// The modal stand-ins render a marker while open, with a button that closes them.
vi.mock('../common/modals/balance-charge-modal.js', () => ({
  BalanceChargeModal: ({
    open,
    onOpenChange,
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
  }) =>
    open ? (
      <div data-slot="balance-charge-modal">
        <button data-slot="close-modal" onClick={() => onOpenChange(false)} />
      </div>
    ) : null,
}));

vi.mock('../ui/avatar.js', () => ({
  Avatar: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  AvatarImage: ({ src, alt }: { src?: string; alt?: string }) => (
    <img data-slot="avatar-image" src={src} alt={alt} />
  ),
  AvatarFallback: ({ children }: { children?: React.ReactNode }) => <span>{children}</span>,
}));

vi.mock('../ui/dropdown-menu.js', () => ({
  DropdownMenu: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuLabel: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuSeparator: () => <hr />,
  DropdownMenuItem: ({
    children,
    onSelect,
  }: {
    children?: React.ReactNode;
    onSelect?: () => void;
  }) => (
    <div role="menuitem" tabIndex={-1} onClick={onSelect}>
      {children}
    </div>
  ),
}));

vi.mock('../common/modals/sync-green-invoice-documents-modal.js', () => ({
  SyncDocumentsModal: ({ opened, close }: { opened: boolean; close: () => void }) =>
    opened ? (
      <div data-slot="pull-documents-modal">
        <button data-slot="close-modal" onClick={close} />
      </div>
    ) : null,
}));

vi.mock('../common/tooltip.js', () => ({
  Tooltip: ({ children }: { children?: React.ReactNode }) => children ?? null,
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const baseUserContext: UserInfo = {
  username: 'john@example.com',
  context: {
    adminBusinessId: '',
    defaultLocalCurrency: 'ILS',
    defaultCryptoConversionFiatCurrency: 'USD',
    ledgerLock: null,
    financialAccountsBusinessesIds: [],
    foreignSecuritiesBusinessId: null,
    locality: 'IL',
    memberships: [],
    activeReadScope: [],
  },
};

function contextWithRole(role: string): UserInfo {
  return {
    ...baseUserContext,
    context: {
      ...baseUserContext.context,
      adminBusinessId: 'business-1',
      activeReadScope: ['business-1'],
      memberships: [{ businessId: 'business-1', role, businessName: 'Acme' }],
    },
  };
}

function sessionWith(viewer: Partial<NonNullable<SessionState['viewer']>>): SessionState {
  return {
    loaded: true,
    error: undefined,
    viewer: {
      email: 'john@example.com',
      emailVerified: true,
      status: 'ACTIVE',
      isSuperAdmin: false,
      hasPendingInvitation: false,
      ...viewer,
    } as SessionState['viewer'],
  };
}

async function renderUserNav(userContext: UserInfo = baseUserContext, session?: SessionState) {
  const container = document.createElement('div');
  document.body.append(container);

  let root: Root | null = null;
  await act(async () => {
    root = createRoot(container);
    root.render(
      React.createElement(
        UserContext.Provider,
        {
          value: {
            userContext,
            setUserContext: () => void 0,
            session,
          },
        },
        React.createElement(MemoryRouter, null, React.createElement(UserNav)),
      ),
    );

    await Promise.resolve();
  });

  const cleanup = async () => {
    await act(async () => {
      root?.unmount();
      await Promise.resolve();
    });
    container.remove();
  };

  return { container, cleanup };
}

describe('UserNav super-admin entry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuth0Mock.mockReturnValue({
      isAuthenticated: true,
      user: { name: 'John Doe', email: 'john@example.com' },
      logout: logoutMock,
    });
  });

  it.each([
    ['a super-admin', sessionWith({ isSuperAdmin: true })],
    ['a member who is not a super-admin', sessionWith({ isSuperAdmin: false })],
    ['a session that has not loaded', undefined],
  ])('has no create-tenant entry for %s (it moved to the sidebar)', async (_label, session) => {
    const { container, cleanup } = await renderUserNav(baseUserContext, session);

    expect(container.textContent).not.toContain('Create Tenant');
    expect(container.querySelector('a[href^="/admin"]')).toBeNull();
    await cleanup();
  });
});

describe('UserNav menu', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    logoutMock.mockResolvedValue(undefined);
  });

  it('renders null when user is not authenticated', async () => {
    useAuth0Mock.mockReturnValue({
      isAuthenticated: false,
      user: null,
      logout: logoutMock,
    });

    const { container, cleanup } = await renderUserNav();

    expect(container.innerHTML).toBe('');
    await cleanup();
  });

  it('shows avatar image when user.picture is available', async () => {
    useAuth0Mock.mockReturnValue({
      isAuthenticated: true,
      user: {
        name: 'John Doe',
        email: 'john@example.com',
        picture: 'https://example.com/john.png',
      },
      logout: logoutMock,
    });

    const { container, cleanup } = await renderUserNav();

    const image = container.querySelector('img[data-slot="avatar-image"]');
    expect(image).toBeTruthy();
    expect(image?.getAttribute('src')).toContain('https://example.com/john.png');

    await cleanup();
  });

  it('shows initials fallback when no picture is available', async () => {
    useAuth0Mock.mockReturnValue({
      isAuthenticated: true,
      user: {
        name: 'John Doe',
        email: 'john@example.com',
      },
      logout: logoutMock,
    });

    const { container, cleanup } = await renderUserNav();

    expect(container.textContent).toContain('JD');
    await cleanup();
  });

  it('shows name and email in dropdown content', async () => {
    useAuth0Mock.mockReturnValue({
      isAuthenticated: true,
      user: {
        name: 'John Doe',
        email: 'john@example.com',
      },
      logout: logoutMock,
    });

    const { container, cleanup } = await renderUserNav();

    const trigger = container.querySelector('button');
    expect(trigger).toBeTruthy();

    await act(async () => {
      trigger?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(document.body.textContent).toContain('John Doe');
    expect(document.body.textContent).toContain('john@example.com');

    await cleanup();
  });

  it('says an email address once when the person has no other name', async () => {
    useAuth0Mock.mockReturnValue({
      isAuthenticated: true,
      user: { email: 'john@example.com' },
      logout: logoutMock,
    });

    const { container, cleanup } = await renderUserNav();

    expect(container.textContent?.split('john@example.com')).toHaveLength(2);

    await cleanup();
  });

  it('links to the manual automations screen instead of running the jobs from the menu', async () => {
    useAuth0Mock.mockReturnValue({
      isAuthenticated: true,
      user: { name: 'John Doe', email: 'john@example.com' },
      logout: logoutMock,
    });

    const { container, cleanup } = await renderUserNav(contextWithRole('business_owner'));

    const link = container.querySelector(`a[href="${ROUTES.CHARGES.MANUAL_AUTOMATIONS}"]`);
    expect(link?.textContent).toContain('Manual Automations');
    // the Deel pull is one of the automations now, not a menu item of its own
    expect(container.textContent).not.toContain('Pull Deel Documents');

    await cleanup();
  });

  it.each(['accountant', 'employee'])(
    'hides manual automations from a %s, whom the server would refuse',
    async role => {
      useAuth0Mock.mockReturnValue({
        isAuthenticated: true,
        user: { name: 'John Doe', email: 'john@example.com' },
        logout: logoutMock,
      });

      const { container, cleanup } = await renderUserNav(contextWithRole(role));

      expect(container.querySelector(`a[href="${ROUTES.CHARGES.MANUAL_AUTOMATIONS}"]`)).toBeNull();
      expect(container.textContent).not.toContain('Manual Automations');

      await cleanup();
    },
  );

  it('hides manual automations when the scope includes a business the user does not own', async () => {
    useAuth0Mock.mockReturnValue({
      isAuthenticated: true,
      user: { name: 'John Doe', email: 'john@example.com' },
      logout: logoutMock,
    });
    const userContext: UserInfo = {
      ...baseUserContext,
      context: {
        ...baseUserContext.context,
        adminBusinessId: 'business-1',
        activeReadScope: ['business-1', 'business-2'],
        memberships: [
          { businessId: 'business-1', role: 'business_owner', businessName: 'Acme' },
          { businessId: 'business-2', role: 'accountant', businessName: 'Globex' },
        ],
      },
    };

    const { container, cleanup } = await renderUserNav(userContext);

    expect(container.textContent).not.toContain('Manual Automations');

    await cleanup();
  });

  it('calls logout with login returnTo when log out is clicked', async () => {
    useAuth0Mock.mockReturnValue({
      isAuthenticated: true,
      user: {
        name: 'John Doe',
        email: 'john@example.com',
      },
      logout: logoutMock,
    });

    const { container, cleanup } = await renderUserNav();

    const trigger = container.querySelector('button');
    expect(trigger).toBeTruthy();

    await act(async () => {
      trigger?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    // The menu item itself, not something in it: Enter picks the item, and it is wider than its text.
    const logoutItem = [...document.body.querySelectorAll('[role="menuitem"]')].find(item =>
      /log out/i.test(item.textContent ?? ''),
    );
    expect(logoutItem).toBeTruthy();

    await act(async () => {
      logoutItem?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(logoutMock).toHaveBeenCalledWith({
      logoutParams: {
        returnTo: `${window.location.origin}${ROUTES.LOGIN}`,
      },
    });

    await cleanup();
  });
});

describe.each(['balance-charge', 'pull-documents'] as const)('the %s modal', modal => {
  const modalSelector = `[data-slot="${modal}-modal"]`;

  beforeEach(() => {
    vi.clearAllMocks();
    useAuth0Mock.mockReturnValue({
      isAuthenticated: true,
      user: { name: 'John Doe', email: 'john@example.com' },
      logout: logoutMock,
    });
  });

  // The menu item a user picks to open this modal. The pull-documents one is an icon button.
  async function pickModal(container: HTMLElement): Promise<void> {
    const button =
      modal === 'balance-charge'
        ? [...container.querySelectorAll('button')].find(
            element => element.textContent?.trim() === 'Add Balance Charge',
          )
        : container.querySelector('svg.lucide-file-down')?.closest('button');
    expect(button, `${modal} menu item`).toBeTruthy();
    await act(async () => {
      button?.click();
      await Promise.resolve();
    });
  }

  it('opens from the menu and closes again', async () => {
    const { container, cleanup } = await renderUserNav();
    await pickModal(container);
    expect(container.querySelector(modalSelector)).toBeTruthy();

    const close = container.querySelector<HTMLElement>(
      `${modalSelector} [data-slot="close-modal"]`,
    );
    await act(async () => {
      close?.click();
      await Promise.resolve();
    });
    expect(container.querySelector(modalSelector)).toBeNull();
    await cleanup();
  });

  it('starts closed on a later mount', async () => {
    const first = await renderUserNav();
    await pickModal(first.container);
    await first.cleanup();

    const second = await renderUserNav();
    expect(second.container.querySelector(modalSelector)).toBeNull();
    await second.cleanup();
  });
});
