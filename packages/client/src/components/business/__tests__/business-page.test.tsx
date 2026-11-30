// @vitest-environment happy-dom

import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Business from '../index.js';

/** Each section is replaced by a marker, so the test only sees which one is mounted. */
function stubSection(testId: string) {
  return (): ReactElement => <div data-testid={testId} />;
}

vi.mock('../business-header.js', () => ({ BusinessHeader: stubSection('header') }));
vi.mock('../contact-info-section.js', () => ({ ContactInfoSection: stubSection('contact') }));
vi.mock('../configurations-section.js', () => ({ ConfigurationsSection: stubSection('config') }));
vi.mock('../charges-section.js', () => ({ ChargesSection: stubSection('charges') }));
vi.mock('../transactions-section.js', () => ({
  TransactionsSection: stubSection('transactions'),
}));
vi.mock('../documents-section.js', () => ({ DocumentsSection: stubSection('documents') }));
vi.mock('../ledger-section.js', () => ({ LedgerSection: stubSection('ledger') }));
vi.mock('../balance-section.js', () => ({ BalanceSection: stubSection('balance') }));
vi.mock('../security-section.js', () => ({ SecuritySection: stubSection('security') }));
vi.mock('../client/contracts-section.js', () => ({ ContractsSection: stubSection('contracts') }));
vi.mock('../client/integrations-section.js', () => ({
  IntegrationsSection: stubSection('integrations'),
}));
vi.mock('../client/charts-section.js', () => ({ ChartsSection: stubSection('charts') }));
vi.mock('../admin/financial-account-section.js', () => ({
  FinancialAccountsSection: stubSection('accounts'),
}));
vi.mock('../admin/admin-business-section.js', () => ({
  AdminBusinessSection: stubSection('admin'),
}));
vi.mock('../admin/securities-settings-section.js', () => ({
  SecuritiesSettingsSection: () => null,
}));
vi.mock('../admin/depreciation-settings-section.js', () => ({
  DepreciationSettingsSection: () => null,
}));
vi.mock('../../admin-settings/provider-integrations/index.js', () => ({
  ProviderIntegrations: stubSection('admin-config'),
}));

const PLAIN_TABS = [
  'Contact',
  'Config',
  'Charges',
  'Transactions',
  'Documents',
  'Ledger',
  'Balance',
];

type Flags = { client?: boolean; admin?: boolean; security?: boolean };

/** Fragment masking is type-only, so the page reads this object as it is. */
function businessData(flags: Flags = {}): never {
  return {
    id: 'business-1',
    ...(flags.client && { clientInfo: { id: 'business-1' } }),
    ...(flags.admin && { adminInfo: { id: 'business-1' } }),
    ...(flags.security && { securityInfo: { id: 'business-1' } }),
  } as never;
}

describe('Business page tabs', () => {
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

  function render(url: string, flags?: Flags): void {
    act(() =>
      root.render(
        <MemoryRouter initialEntries={[url]}>
          <Business data={businessData(flags)} />
        </MemoryRouter>,
      ),
    );
  }

  /** Markers of the section content currently mounted, header excluded. */
  function mountedSections(): string[] {
    return [...container.querySelectorAll('[data-testid]')]
      .map(element => element.getAttribute('data-testid')!)
      .filter(testId => testId !== 'header');
  }

  function triggerLabels(): string[] {
    return [...container.querySelectorAll('[role="tab"]')].map(
      trigger => trigger.textContent?.trim() ?? '',
    );
  }

  function selectedTrigger(): string | undefined {
    return [...container.querySelectorAll('[role="tab"]')]
      .find(trigger => trigger.getAttribute('aria-selected') === 'true')
      ?.textContent?.trim();
  }

  it('shows the contact tab by default', () => {
    render('/businesses/business-1');

    expect(mountedSections()).toEqual(['contact']);
    expect(selectedTrigger()).toBe('Contact');
  });

  it('shows the section named by ?tab=', () => {
    render('/businesses/business-1?tab=ledger');

    expect(mountedSections()).toEqual(['ledger']);
    expect(selectedTrigger()).toBe('Ledger');
  });

  it('lists only the common tabs for a plain business', () => {
    render('/businesses/business-1');

    expect(triggerLabels()).toEqual(PLAIN_TABS);
  });

  it('adds Contracts and Integrations for a client', () => {
    render('/businesses/business-1', { client: true });

    expect(triggerLabels()).toEqual([...PLAIN_TABS, 'Contracts', 'Integrations']);
  });

  it('adds Accounts, Admin and Admin Config for an admin', () => {
    render('/businesses/business-1', { admin: true });

    expect(triggerLabels()).toEqual([...PLAIN_TABS, 'Accounts', 'Admin', 'Admin Config']);
  });

  it('adds Security for a security', () => {
    render('/businesses/business-1', { security: true });

    expect(triggerLabels()).toEqual([...PLAIN_TABS, 'Security']);
  });

  it('shows the charts content on a client even though it has no trigger', () => {
    render('/businesses/business-1?tab=charts', { client: true });

    expect(mountedSections()).toEqual(['charts']);
    expect(triggerLabels()).not.toContain('Charts');
  });

  it('shows the contact content for an unknown tab', () => {
    render('/businesses/business-1?tab=bogus');

    expect(mountedSections()).toEqual(['contact']);
  });

  it('shows the contact content for a tab the business does not have', () => {
    render('/businesses/business-1?tab=accounts');

    expect(mountedSections()).toEqual(['contact']);
  });
});
