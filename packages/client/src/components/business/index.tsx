import { lazy, Suspense, type ReactElement } from 'react';
import {
  ArrowLeftRight,
  Building2,
  CandlestickChart,
  ChartLine,
  DollarSign,
  FileCheck,
  FileText,
  Notebook,
  Plug,
  Settings,
  Shield,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import {
  BUSINESS_DEFAULT_TAB,
  BUSINESS_TAB_LABELS,
  ROUTES,
  type BusinessTab,
} from '@/router/routes.js';
import { t } from '../../i18n/index.js';
import type { Business_entity$key } from '../../relay/__generated__/Business_entity.graphql.js';
import {
  EmailLogCard,
  prefetchEmailLogCard,
} from '../admin-settings/email-ingestion/email-log-card.js';
import {
  prefetchSenderTagRulesCard,
  SenderTagRulesCard,
} from '../admin-settings/email-ingestion/sender-tag-rules-card.js';
import { ProviderIntegrations } from '../admin-settings/provider-integrations/index.js';
import { EntityPageLayout, type EntityTab } from '../financial-entity/entity-page-layout.js';
import { BalanceSection } from '../financial-entity/sections/balance-section.js';
import { LazyEntityChargesSection } from '../financial-entity/sections/charges-section-loader.js';
import { LedgerSection } from '../financial-entity/sections/ledger-section.js';
import { useEntityTabPrefetches } from '../financial-entity/use-entity-tab-prefetches.js';
import { prefetchAll } from '../financial-entity/use-prefetch-tabs.js';
import { AccounterBarSpinner } from '../ui/accounter-spinner.js';
import { AdminBusinessSection } from './admin/admin-business-section.js';
import { DepreciationCategoryAccountsSection } from './admin/depreciation-category-accounts-section.js';
import { DepreciationSettingsSection } from './admin/depreciation-settings-section.js';
import { EquitySettingsSection } from './admin/equity-settings-section.js';
import {
  FinancialAccountsSection,
  prefetchFinancialAccountsSection,
} from './admin/financial-account-section.js';
import { SecuritiesSettingsSection } from './admin/securities-settings-section.js';
import { TaxIncentivesSection } from './admin/tax-incentives-section.js';
import { BusinessHeader } from './business-header.js';
import { getBusinessRoles, isBusinessTabEnabled } from './business-tabs.js';
import { ContractsSection, prefetchContractsSection } from './client/contracts-section.js';
import { IntegrationsSection } from './client/integrations-section.js';
import { ConfigurationsSection } from './configurations-section.js';
import { ContactInfoSection } from './contact-info-section.js';
import { DocumentsSection, prefetchDocumentsSection } from './documents-section.js';
import { prefetchSecuritySection, SecuritySection } from './security-section.js';
import { prefetchTransactionsSection, TransactionsSection } from './transactions-section.js';

/** The charts carry the chart library (about 320 KB): loaded when the tab opens, not with the page. */
const ChartsSection = lazy(() =>
  import('./client/charts-section.js').then(module => ({ default: module.ChartsSection })),
);

const entityFragment = graphql`
  fragment Business_entity on Business {
    __typename
    id
    ... on LtdFinancialEntity {
      clientInfo {
        id
      }
      adminInfo {
        id
      }
      securityInfo {
        id
      }
    }
    # Null for a business that is not a company; the integrations tab is a client's, and every
    # client is one.
    ...IntegrationsSection_business @alias(as: "company")
    ...BusinessHeader_business
    ...ContactInfoSection_business
    ...ConfigurationsSection_business
    ...AdminBusinessSection_business
  }
`;

interface Props {
  entity: Business_entity$key;
  refetchBusiness?: () => Promise<void>;
}

export default function Business({ entity, refetchBusiness }: Props): ReactElement {
  const business = useFragment(entityFragment, entity);

  const roles = getBusinessRoles(business);
  const prefetch = useEntityTabPrefetches(business.id, 'all');

  const tabs: EntityTab<BusinessTab>[] = [
    {
      value: 'contact',
      label: BUSINESS_TAB_LABELS.contact,
      icon: Building2,
      content: <ContactInfoSection business={business} refetchBusiness={refetchBusiness} />,
    },
    {
      value: 'config',
      label: BUSINESS_TAB_LABELS.config,
      icon: Settings,
      content: <ConfigurationsSection business={business} refetchBusiness={refetchBusiness} />,
    },
    {
      value: 'charges',
      prefetch: prefetch.charges,
      label: BUSINESS_TAB_LABELS.charges,
      icon: DollarSign,
      content: (
        <Suspense fallback={<AccounterBarSpinner />}>
          <LazyEntityChargesSection
            entityId={business.id}
            description={t('Recurring and one-time charges for this business')}
          />
        </Suspense>
      ),
    },
    {
      value: 'transactions',
      prefetch: () => prefetchTransactionsSection(business.id),
      label: BUSINESS_TAB_LABELS.transactions,
      icon: ArrowLeftRight,
      content: <TransactionsSection businessId={business.id} />,
    },
    {
      value: 'documents',
      prefetch: () => prefetchDocumentsSection(business.id),
      label: BUSINESS_TAB_LABELS.documents,
      icon: FileText,
      content: <DocumentsSection businessId={business.id} />,
    },
    {
      value: 'ledger',
      prefetch: prefetch.ledger,
      label: BUSINESS_TAB_LABELS.ledger,
      icon: Notebook,
      content: <LedgerSection entityId={business.id} defaultYear="all" />,
    },
    {
      value: 'balance',
      prefetch: prefetch.balance,
      label: BUSINESS_TAB_LABELS.balance,
      icon: ChartLine,
      content: (
        <BalanceSection
          entityId={business.id}
          fullscreenHref={ROUTES.BUSINESSES.DETAIL_LEDGER(business.id)}
          defaultYear="all"
          showChart
        />
      ),
    },
    {
      value: 'security',
      prefetch: () => prefetchSecuritySection(business.id),
      label: BUSINESS_TAB_LABELS.security,
      icon: CandlestickChart,
      enabled: isBusinessTabEnabled('security', roles),
      // Keyed so another security starts from "All accounts", not this one's pick.
      content: <SecuritySection key={business.id} businessId={business.id} />,
    },
    {
      value: 'contracts',
      prefetch: () => prefetchContractsSection(business.id),
      label: BUSINESS_TAB_LABELS.contracts,
      icon: FileCheck,
      enabled: isBusinessTabEnabled('contracts', roles),
      content: <ContractsSection clientId={business.id} />,
    },
    {
      value: 'integrations',
      label: BUSINESS_TAB_LABELS.integrations,
      icon: Plug,
      enabled: isBusinessTabEnabled('integrations', roles),
      // Its fragment exists on companies only. The tab is enabled for clients, all of them companies.
      content: business.company && (
        <IntegrationsSection business={business.company} refetchBusiness={refetchBusiness} />
      ),
    },
    {
      value: 'charts',
      label: BUSINESS_TAB_LABELS.charts,
      icon: TrendingUp,
      enabled: isBusinessTabEnabled('charts', roles),
      // Reachable by a link only: it has never had a trigger.
      listed: false,
      content: (
        <Suspense fallback={<AccounterBarSpinner />}>
          <ChartsSection />
        </Suspense>
      ),
    },
    {
      value: 'accounts',
      prefetch: () => prefetchFinancialAccountsSection(business.id),
      label: BUSINESS_TAB_LABELS.accounts,
      icon: Wallet,
      enabled: isBusinessTabEnabled('accounts', roles),
      content: <FinancialAccountsSection adminId={business.id} />,
    },
    {
      value: 'admin',
      label: BUSINESS_TAB_LABELS.admin,
      icon: Shield,
      enabled: isBusinessTabEnabled('admin', roles),
      content: (
        <div className="flex flex-col gap-4">
          <AdminBusinessSection business={business} refetchBusiness={refetchBusiness} />
          <SecuritiesSettingsSection adminBusinessId={business.id} />
          <DepreciationSettingsSection adminBusinessId={business.id} />
          <DepreciationCategoryAccountsSection adminBusinessId={business.id} />
          <EquitySettingsSection adminBusinessId={business.id} />
          <TaxIncentivesSection adminBusinessId={business.id} />
        </div>
      ),
    },
    {
      value: 'admin-config',
      prefetch: () =>
        prefetchAll(prefetchSenderTagRulesCard(business.id), prefetchEmailLogCard(business.id)),
      label: BUSINESS_TAB_LABELS['admin-config'],
      icon: Shield,
      enabled: isBusinessTabEnabled('admin-config', roles),
      content: (
        <div className="flex flex-col gap-4">
          <ProviderIntegrations />
          <SenderTagRulesCard businessId={business.id} />
          <EmailLogCard businessId={business.id} />
        </div>
      ),
    },
  ];

  return (
    <EntityPageLayout
      header={<BusinessHeader business={business} />}
      tabs={tabs}
      defaultTab={BUSINESS_DEFAULT_TAB}
    />
  );
}
