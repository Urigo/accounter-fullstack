import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Business from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { searchParamsMock, sectionPropsMock, stub } = vi.hoisted(() => {
  const sectionPropsMock = vi.fn<(section: string, props: Record<string, unknown>) => void>();
  return {
    searchParamsMock: vi.fn<() => URLSearchParams>(),
    sectionPropsMock,
    /** Replaces a section with a stub that records the props the page hands it */
    stub:
      (section: string) =>
      (props: Record<string, unknown>): null => {
        sectionPropsMock(section, props);
        return null;
      },
  };
});

vi.mock('react-router-dom', () => ({
  useSearchParams: () => [searchParamsMock(), vi.fn()],
}));

vi.mock('../contact-info-section.js', () => ({ ContactInfoSection: stub('contact') }));
vi.mock('../configurations-section.js', () => ({ ConfigurationsSection: stub('config') }));
vi.mock('../client/integrations-section.js', () => ({
  IntegrationsSection: stub('integrations'),
}));
vi.mock('../admin/admin-business-section.js', () => ({ AdminBusinessSection: stub('admin') }));

// Sections that read their own data and never save into the business payload
vi.mock('../business-header.js', () => ({ BusinessHeader: stub('header') }));
vi.mock('../charges-section.js', () => ({ ChargesSection: stub('charges') }));
vi.mock('../transactions-section.js', () => ({ TransactionsSection: stub('transactions') }));
vi.mock('../documents-section.js', () => ({ DocumentsSection: stub('documents') }));
vi.mock('../ledger-section.js', () => ({ LedgerSection: stub('ledger') }));
vi.mock('../balance-section.js', () => ({ BalanceSection: stub('balance') }));
vi.mock('../security-section.js', () => ({ SecuritySection: stub('security') }));
vi.mock('../client/contracts-section.js', () => ({ ContractsSection: stub('contracts') }));
vi.mock('../client/charts-section.js', () => ({ ChartsSection: stub('charts') }));
vi.mock('../admin/depreciation-settings-section.js', () => ({
  DepreciationSettingsSection: stub('depreciation'),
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

/**
 * Sections that save into the business payload (they seed their form from `data`). The page no
 * longer reloads on tab clicks, so each of these must be handed `refetchBusiness`, or its tab
 * shows stale values after a save. Add a section here when it starts saving.
 */
const SAVING_SECTIONS = [
  { section: 'contact', tab: 'contact' },
  { section: 'config', tab: 'config' },
  { section: 'integrations', tab: 'integrations' },
  { section: 'admin', tab: 'admin' },
];

// The page reads this fragment through `getFragmentData`, which returns it unchanged at runtime
const business = {
  __typename: 'LtdFinancialEntity',
  id: 'business-1',
  clientInfo: { id: 'business-1' },
  adminInfo: { id: 'business-1' },
};

describe('Business page', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    sectionPropsMock.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it.each(SAVING_SECTIONS)(
    'hands the $section section refetchBusiness',
    ({ section, tab }) => {
      searchParamsMock.mockReturnValue(new URLSearchParams({ tab }));
      const refetchBusiness = vi.fn();

      act(() =>
        root.render(
          <Business
            data={business as unknown as Parameters<typeof Business>[0]['data']}
            refetchBusiness={refetchBusiness}
          />,
        ),
      );

      const call = sectionPropsMock.mock.calls.find(([name]) => name === section);
      expect(call, `the ${section} section rendered`).toBeDefined();
      expect(call![1].refetchBusiness).toBe(refetchBusiness);
    },
  );
});
