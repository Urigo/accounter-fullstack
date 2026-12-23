import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserContext, type UserInfo } from '../../../providers/index.js';
import { BusinessScopeSwitcher } from '../business-scope-switcher.js';

const { useMyMembershipsMock, getBusinessScopeIdsMock, setBusinessScopeMock } = vi.hoisted(() => ({
  useMyMembershipsMock: vi.fn(),
  getBusinessScopeIdsMock: vi.fn<() => string[]>(),
  setBusinessScopeMock: vi.fn<(ids: string[]) => void>(),
}));

vi.mock('../../../hooks/use-my-memberships.js', () => ({
  useMyMemberships: useMyMembershipsMock,
}));

// The applied scope lives in the urql provider's module state; these stand in for it.
vi.mock('../../../providers/urql.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../providers/urql.js')>()),
  getBusinessScopeIds: getBusinessScopeIdsMock,
  setBusinessScope: setBusinessScopeMock,
}));

type SelectHandler = (event: { preventDefault: () => void }) => void;

// Always open, with buttons standing in for Radix: opening, closing, and picking an item (whose
// onSelect gets an event, as Radix passes one).
vi.mock('../../ui/dropdown-menu.js', () => {
  const Item = ({
    children,
    onSelect,
    checked,
    ...props
  }: {
    children?: React.ReactNode;
    onSelect?: SelectHandler;
    checked?: boolean;
    'data-option'?: string;
  }) => (
    <button
      data-option={props['data-option']}
      data-checked={checked === undefined ? undefined : String(checked)}
      onClick={() => onSelect?.({ preventDefault: () => void 0 })}
    >
      {children}
    </button>
  );
  return {
    DropdownMenu: ({
      children,
      onOpenChange,
    }: {
      children?: React.ReactNode;
      onOpenChange?: (open: boolean) => void;
    }) => (
      <div>
        <button data-slot="open-menu" onClick={() => onOpenChange?.(true)} />
        {children}
        <button data-slot="close-menu" onClick={() => onOpenChange?.(false)} />
      </div>
    ),
    DropdownMenuTrigger: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
    DropdownMenuContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
    DropdownMenuLabel: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
    DropdownMenuSeparator: () => <hr />,
    DropdownMenuItem: Item,
    DropdownMenuCheckboxItem: Item,
  };
});

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const memberships = [
  { businessId: 'business-1', role: 'business_owner', businessName: 'Acme' },
  { businessId: 'business-2', role: 'business_owner', businessName: 'Globex' },
  { businessId: 'business-3', role: 'accountant', businessName: 'Initech' },
];

function contextWith(list: typeof memberships): UserInfo {
  return {
    username: 'john@example.com',
    context: {
      adminBusinessId: 'business-1',
      defaultLocalCurrency: 'ILS',
      defaultCryptoConversionFiatCurrency: 'USD',
      ledgerLock: null,
      financialAccountsBusinessesIds: [],
      foreignSecuritiesBusinessId: null,
      locality: 'IL',
      memberships: list,
      activeReadScope: [],
    },
  };
}

async function render(userContext: UserInfo) {
  const container = document.createElement('div');
  document.body.append(container);
  let root: Root | null = null;
  await act(async () => {
    root = createRoot(container);
    root.render(
      <UserContext.Provider value={{ userContext, setUserContext: () => void 0 }}>
        <BusinessScopeSwitcher />
      </UserContext.Provider>,
    );
    await Promise.resolve();
  });
  return {
    container,
    cleanup: async () => {
      await act(async () => {
        root?.unmount();
        await Promise.resolve();
      });
      container.remove();
    },
  };
}

async function click(container: HTMLElement, selector: string): Promise<void> {
  const element = container.querySelector<HTMLElement>(selector);
  expect(element, selector).toBeTruthy();
  await act(async () => {
    element?.click();
    await Promise.resolve();
  });
}

const toggle = (container: HTMLElement, id: string) => click(container, `[data-option="${id}"]`);
const label = (container: HTMLElement) =>
  container.querySelector('[data-slot="business-scope"]')?.textContent;

describe('BusinessScopeSwitcher', () => {
  let appliedScope: string[];

  beforeEach(() => {
    vi.clearAllMocks();
    useMyMembershipsMock.mockReturnValue({ fetching: false, memberships: [] });
    appliedScope = [];
    getBusinessScopeIdsMock.mockImplementation(() => appliedScope);
    setBusinessScopeMock.mockImplementation(ids => {
      appliedScope = ids;
    });
  });

  it('names the applied scope in the header', async () => {
    appliedScope = ['business-3', 'business-1'];
    const { container, cleanup } = await render(contextWith(memberships));
    expect(label(container)).toContain('Initech +1');
    await cleanup();
  });

  it('shows the only business as plain text, with no menu', async () => {
    const { container, cleanup } = await render(contextWith([memberships[0]]));
    expect(label(container)).toBe('Acme');
    expect(container.querySelector('[data-option]')).toBeNull();
    await cleanup();
  });

  it('labels the options from the unscoped membership query', async () => {
    // What the scoped user context can see: only the in-scope business is named.
    const scoped = [memberships[0], { ...memberships[1], businessName: null }];
    useMyMembershipsMock.mockReturnValue({
      fetching: false,
      memberships: [
        { businessId: 'business-1', businessName: 'Acme' },
        { businessId: 'business-2', businessName: 'Globex' },
      ],
    });
    const { container, cleanup } = await render(
      contextWith(scoped as unknown as typeof memberships),
    );
    expect(container.querySelector('[data-option="business-2"]')?.textContent).toBe('Globex');
    await cleanup();
  });

  it('falls back to the user context memberships when the unscoped query yields nothing', async () => {
    const scoped = [memberships[0], { ...memberships[1], businessName: null }];
    const { container, cleanup } = await render(
      contextWith(scoped as unknown as typeof memberships),
    );
    expect(container.querySelector('[data-option="business-2"]')?.textContent).toBe('Unknown');
    await cleanup();
  });

  it('applies the toggled businesses once, in click order, when the menu closes', async () => {
    const { container, cleanup } = await render(contextWith(memberships));
    await click(container, '[data-slot="open-menu"]');
    await toggle(container, 'business-1');
    await toggle(container, 'business-3');
    await toggle(container, 'business-2');
    expect(setBusinessScopeMock).not.toHaveBeenCalled();
    // The first one picked is where new records are written.
    expect(container.querySelector('[data-option="business-1"]')?.textContent).toContain(
      'writes here',
    );

    await click(container, '[data-slot="close-menu"]');
    expect(setBusinessScopeMock).toHaveBeenCalledTimes(1);
    expect(setBusinessScopeMock).toHaveBeenCalledWith(['business-1', 'business-3', 'business-2']);
    await cleanup();
  });

  it('does not apply a selection that ends where it started', async () => {
    appliedScope = ['business-1'];
    const { container, cleanup } = await render(contextWith(memberships));
    await click(container, '[data-slot="open-menu"]');
    await toggle(container, 'business-2');
    await toggle(container, 'business-2');
    await click(container, '[data-slot="close-menu"]');
    expect(setBusinessScopeMock).not.toHaveBeenCalled();
    await cleanup();
  });

  it('applies a reordered selection, since the order picks the write target', async () => {
    appliedScope = ['business-1', 'business-2'];
    const { container, cleanup } = await render(contextWith(memberships));
    await click(container, '[data-slot="open-menu"]');
    await toggle(container, 'business-1');
    await toggle(container, 'business-1');
    await click(container, '[data-slot="close-menu"]');
    expect(setBusinessScopeMock).toHaveBeenCalledWith(['business-2', 'business-1']);
    await cleanup();
  });

  it('applies "All businesses" as an empty scope', async () => {
    appliedScope = ['business-1', 'business-2'];
    const { container, cleanup } = await render(contextWith(memberships));
    await click(container, '[data-slot="open-menu"]');
    await toggle(container, 'all');
    await click(container, '[data-slot="close-menu"]');
    expect(setBusinessScopeMock).toHaveBeenCalledWith([]);
    await cleanup();
  });

  it('starts from the applied scope each time the menu opens, dropping an unapplied edit', async () => {
    appliedScope = ['business-1'];
    const { container, cleanup } = await render(contextWith(memberships));
    await click(container, '[data-slot="open-menu"]');
    await toggle(container, 'business-2');
    // The scope changed elsewhere (another tab, a remount) before this menu reopened.
    appliedScope = ['business-3'];
    await click(container, '[data-slot="open-menu"]');
    expect(
      container.querySelector('[data-option="business-3"]')?.getAttribute('data-checked'),
    ).toBe('true');
    expect(
      container.querySelector('[data-option="business-2"]')?.getAttribute('data-checked'),
    ).toBe('false');
    await cleanup();
  });
});
