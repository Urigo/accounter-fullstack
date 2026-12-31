import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BusinessHeader_business$key } from '../../../relay/__generated__/BusinessHeader_business.graphql.js';
import { fragmentKey } from '../../../relay/testing.js';
import { BusinessHeader } from '../business-header.js';

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type LtdOverrides = Partial<{
  isActive: boolean;
  governmentId: string | null;
  adminInfo: { id: string } | null;
  clientInfo: { id: string } | null;
  createdAt: Date;
}>;

function ltd(overrides: LtdOverrides = {}): BusinessHeader_business$key {
  return fragmentKey<BusinessHeader_business$key>({
    __typename: 'LtdFinancialEntity' as const,
    id: 'business-1',
    name: 'Acme Ltd',
    createdAt: new Date(2023, 2, 15),
    isActive: true,
    governmentId: '515151515',
    adminInfo: null,
    clientInfo: null,
    ...overrides,
  });
}

describe('BusinessHeader', () => {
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

  const render = (business: BusinessHeader_business$key): void =>
    act(() => root.render(<BusinessHeader business={business} />));

  /** The badge texts, in the order they appear next to the name */
  const badges = (): string[] =>
    [...(container.querySelector('h1')?.parentElement?.children ?? [])]
      .filter(element => element.tagName !== 'H1')
      .map(badge => badge.textContent ?? '');

  it('shows the name as the page heading and the business id under it', () => {
    render(ltd());

    expect(container.querySelector('h1')?.textContent).toBe('Acme Ltd');
    expect(container.textContent).toContain('Business ID: business-1');
  });

  it('shows Active for an active business and Inactive for an inactive one', () => {
    render(ltd({ isActive: true }));
    expect(badges()).toEqual(['Active']);

    render(ltd({ isActive: false }));
    expect(badges()).toEqual(['Inactive']);
  });

  it('styles Active as secondary, Inactive as destructive, and Admin and Client as outline', () => {
    /** One class that only that badge variant carries */
    const variantClass = {
      secondary: 'bg-gray-100',
      destructive: 'bg-red-500',
      outline: 'text-gray-950',
    };
    const badgeElements = (): Element[] => [...container.querySelectorAll('[data-slot="badge"]')];

    render(ltd({ adminInfo: { id: 'admin-1' }, clientInfo: { id: 'client-1' } }));
    const [active, admin, client] = badgeElements();
    expect(active?.classList.contains(variantClass.secondary)).toBe(true);
    expect(admin?.classList.contains(variantClass.outline)).toBe(true);
    expect(client?.classList.contains(variantClass.outline)).toBe(true);

    render(ltd({ isActive: false }));
    const [inactive] = badgeElements();
    expect(inactive?.classList.contains(variantClass.destructive)).toBe(true);
  });

  it('shows the Admin and Client badges after the status, only when the business has them', () => {
    render(ltd({ adminInfo: { id: 'admin-1' }, clientInfo: { id: 'client-1' } }));
    expect(badges()).toEqual(['Active', 'Admin', 'Client']);

    render(ltd({ clientInfo: { id: 'client-1' } }));
    expect(badges()).toEqual(['Active', 'Client']);

    render(ltd({ adminInfo: { id: 'admin-1' } }));
    expect(badges()).toEqual(['Active', 'Admin']);
  });

  it('shows the Tax ID only when the business has a governmentId', () => {
    render(ltd({ governmentId: '515151515' }));
    expect(container.textContent).toContain('Tax ID');
    expect(container.textContent).toContain('515151515');

    render(ltd({ governmentId: null }));
    expect(container.textContent).not.toContain('Tax ID');
  });

  it('shows "Since" as the creation month, formatted MMM yyyy', () => {
    render(ltd({ createdAt: new Date(2023, 2, 15) }));

    expect(container.textContent).toContain('Since');
    expect(container.textContent).toContain('Mar 2023');
  });

  it('renders nothing visible for an entity that is not a Ltd', () => {
    render(
      fragmentKey<BusinessHeader_business$key>({
        __typename: 'PersonalFinancialEntity',
        id: 'person-1',
        name: 'Jane Doe',
        createdAt: new Date(2023, 2, 15),
        isActive: true,
      }),
    );

    expect(container.querySelector('header')).toBeNull();
    expect(container.querySelector('h1')).toBeNull();
    expect(container.textContent).toBe('');
  });
});
