import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Business_entity$key } from '../../../relay/__generated__/Business_entity.graphql.js';
import { fragmentKey } from '../../../relay/testing.js';
import Business from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { sectionPropsMock, stub } = vi.hoisted(() => {
  const sectionPropsMock = vi.fn<(section: string, props: Record<string, unknown>) => void>();
  return {
    sectionPropsMock,
    /** Replaces a section with a marker that records the props the page hands it */
    stub:
      (section: string) =>
      (props: Record<string, unknown>): ReactElement => {
        sectionPropsMock(section, props);
        return <div data-testid={section} />;
      },
  };
});

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

vi.mock('../contact-info-section.js', () => ({ ContactInfoSection: stub('contact') }));
vi.mock('../configurations-section.js', () => ({ ConfigurationsSection: stub('config') }));
vi.mock('../client/integrations-section.js', () => ({
  IntegrationsSection: stub('integrations'),
}));
vi.mock('../admin/admin-business-section.js', () => ({ AdminBusinessSection: stub('admin') }));

// Sections that read their own data and never save into the business payload
vi.mock('../business-header.js', () => ({ BusinessHeader: stub('header') }));
vi.mock('../../financial-entity/sections/charges-section.js', () => ({
  EntityChargesSection: stub('charges'),
}));
vi.mock('../transactions-section.js', () => ({ TransactionsSection: stub('transactions') }));
vi.mock('../documents-section.js', () => ({ DocumentsSection: stub('documents') }));
vi.mock('../../financial-entity/sections/ledger-section.js', () => ({
  LedgerSection: stub('ledger'),
}));
vi.mock('../../financial-entity/sections/balance-section.js', () => ({
  BalanceSection: stub('balance'),
}));
vi.mock('../security-section.js', () => ({ SecuritySection: stub('security') }));
vi.mock('../client/contracts-section.js', () => ({ ContractsSection: stub('contracts') }));
vi.mock('../charts/charts-section.js', () => ({ ChartsSection: stub('charts') }));
vi.mock('../admin/depreciation-category-accounts-section.js', () => ({
  DepreciationCategoryAccountsSection: stub('depreciation-category-accounts'),
}));
vi.mock('../admin/depreciation-settings-section.js', () => ({
  DepreciationSettingsSection: stub('depreciation'),
}));
vi.mock('../admin/equity-settings-section.js', () => ({
  EquitySettingsSection: stub('equity-settings'),
}));
vi.mock('../admin/financial-account-section.js', () => ({
  FinancialAccountsSection: stub('accounts'),
}));
vi.mock('../admin/securities-settings-section.js', () => ({
  SecuritiesSettingsSection: stub('securities-settings'),
}));
vi.mock('../../admin-settings/provider-integrations/index.js', () => ({
  ProviderIntegrations: stub('provider-integrations'),
}));
vi.mock('../../admin-settings/email-ingestion/sender-tag-rules-card.js', () => ({
  SenderTagRulesCard: stub('sender-tag-rules'),
}));
vi.mock('../../admin-settings/email-ingestion/email-log-card.js', () => ({
  EmailLogCard: stub('email-log'),
}));

/**
 * Sections that save into the business payload (they seed their form from `business`). The page no
 * longer reloads on tab clicks, so each of these must be handed `refetchBusiness`, or its tab
 * shows stale values after a save. Add a section here when it starts saving.
 */
const SAVING_SECTIONS = [
  { section: 'contact', tab: 'contact' },
  { section: 'config', tab: 'config' },
  { section: 'integrations', tab: 'integrations' },
  { section: 'admin', tab: 'admin' },
];

const PLAIN_TABS = [
  'Contact',
  'Config',
  'Charges',
  'Transactions',
  'Documents',
  'Ledger',
  'Balance',
  'Charts',
];

/** Records the live query string so tests can assert what the page wrote. */
let currentSearch = '';
function LocationProbe(): null {
  currentSearch = useLocation().search;
  return null;
}

/** Every tab value the page can show, with the sections its content mounts, all flags on. */
const ALL_TABS = [
  { tab: 'contact', sections: ['contact'] },
  { tab: 'config', sections: ['config'] },
  { tab: 'charges', sections: ['charges'] },
  { tab: 'transactions', sections: ['transactions'] },
  { tab: 'documents', sections: ['documents'] },
  { tab: 'ledger', sections: ['ledger'] },
  { tab: 'balance', sections: ['balance'] },
  { tab: 'security', sections: ['security'] },
  { tab: 'contracts', sections: ['contracts'] },
  { tab: 'integrations', sections: ['integrations'] },
  { tab: 'charts', sections: ['charts'] },
  { tab: 'accounts', sections: ['accounts'] },
  { tab: 'admin', sections: ['admin', 'securities-settings', 'depreciation', 'depreciation-category-accounts', 'equity-settings'] },
  { tab: 'admin-config', sections: ['provider-integrations', 'sender-tag-rules', 'email-log'] },
];

type Flags = { client?: boolean; admin?: boolean; security?: boolean };

/** The page's fragment data, handed back as it is by the mocked `useFragment` */
function businessData(flags: Flags = {}): Business_entity$key {
  return fragmentKey<Business_entity$key>({
    __typename: 'LtdFinancialEntity',
    id: 'business-1',
    clientInfo: flags.client ? { id: 'business-1' } : null,
    adminInfo: flags.admin ? { id: 'business-1' } : null,
    securityInfo: flags.security ? { id: 'business-1' } : null,
    // The integrations section's fragment, present on every company
    company: {},
  });
}

/** Lets the tabs that load their code on demand (Charges) finish loading it. */
const loadLazyTabs = () =>
  act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });

describe('Business page', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    sectionPropsMock.mockReset();
    currentSearch = '';
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  function render(url: string, flags?: Flags, refetchBusiness?: () => Promise<void>): void {
    act(() =>
      root.render(
        <MemoryRouter initialEntries={[url]}>
          <LocationProbe />
          <Business entity={businessData(flags)} refetchBusiness={refetchBusiness} />
        </MemoryRouter>,
      ),
    );
  }

  describe('refetching', () => {
    it.each(SAVING_SECTIONS)('hands the $section section refetchBusiness', ({ section, tab }) => {
      const refetchBusiness = vi.fn();

      render(`/businesses/business-1?tab=${tab}`, { client: true, admin: true }, refetchBusiness);

      const call = sectionPropsMock.mock.calls.find(([name]) => name === section);
      expect(call, `the ${section} section rendered`).toBeDefined();
      expect(call![1].refetchBusiness).toBe(refetchBusiness);
    });
  });

  describe('tabs', () => {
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

    it('opens the ledger on all years, so its data is unchanged by the year filter', () => {
      render('/businesses/business-1?tab=ledger');

      const call = sectionPropsMock.mock.calls.find(([name]) => name === 'ledger');
      expect(call![1]).toEqual({ entityId: 'business-1', defaultYear: 'all' });
    });

    it('opens the balance on all years, linked to the full-screen ledger', () => {
      render('/businesses/business-1?tab=balance');

      const call = sectionPropsMock.mock.calls.find(([name]) => name === 'balance');
      expect(call![1]).toEqual({
        entityId: 'business-1',
        fullscreenHref: '/businesses/business-1/ledger',
        defaultYear: 'all',
        showChart: true,
      });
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

    it('lists every tab in order for a business that is a client, admin and security', () => {
      render('/businesses/business-1', { client: true, admin: true, security: true });

      expect(triggerLabels()).toEqual([
        ...PLAIN_TABS,
        'Security',
        'Contracts',
        'Integrations',
        'Accounts',
        'Admin',
        'Admin Config',
      ]);
    });

    it.each([true, false])('tells the charts whether the business is a client: %s', client => {
      render('/businesses/business-1?tab=charts', { client });

      const call = sectionPropsMock.mock.calls.find(([name]) => name === 'charts');
      expect(call![1]).toEqual({ businessId: 'business-1', isClient: client });
    });

    it.each(ALL_TABS)('mounts the $tab content for ?tab=$tab', async ({ tab, sections }) => {
      render(`/businesses/business-1?tab=${tab}`, { client: true, admin: true, security: true });
      await loadLazyTabs();

      expect(mountedSections()).toEqual(sections);
    });

    it('writes ?tab= and shows the section when a trigger is clicked, keeping other params', () => {
      render('/businesses/business-1?year=2026');
      expect(mountedSections()).toEqual(['contact']);

      const ledgerTrigger = [...container.querySelectorAll('[role="tab"]')].find(
        trigger => trigger.textContent?.trim() === 'Ledger',
      )!;
      // Radix activates a trigger on a primary-button mousedown, not on click
      act(() => {
        ledgerTrigger.dispatchEvent(
          new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }),
        );
      });

      expect(new URLSearchParams(currentSearch).get('tab')).toBe('ledger');
      expect(new URLSearchParams(currentSearch).get('year')).toBe('2026');
      expect(mountedSections()).toEqual(['ledger']);
      expect(selectedTrigger()).toBe('Ledger');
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
});
