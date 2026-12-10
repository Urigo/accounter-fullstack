import type { ReactElement } from 'react';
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
import { getFragmentData, type FragmentType } from '@/gql/index.js';
import {
  BUSINESS_DEFAULT_TAB,
  BUSINESS_TAB_LABELS,
  ROUTES,
  type BusinessTab,
} from '@/router/routes.js';
import { BusinessPageFragmentDoc } from '../../gql/graphql.js';
import { EmailLogCard } from '../admin-settings/email-ingestion/email-log-card.js';
import { SenderTagRulesCard } from '../admin-settings/email-ingestion/sender-tag-rules-card.js';
import { ProviderIntegrations } from '../admin-settings/provider-integrations/index.js';
import { EntityPageLayout, type EntityTab } from '../financial-entity/entity-page-layout.js';
import { BalanceSection } from '../financial-entity/sections/balance-section.js';
import { EntityChargesSection } from '../financial-entity/sections/charges-section.js';
import { LedgerSection } from '../financial-entity/sections/ledger-section.js';
import { AdminBusinessSection } from './admin/admin-business-section.js';
import { DepreciationSettingsSection } from './admin/depreciation-settings-section.js';
import { FinancialAccountsSection } from './admin/financial-account-section.js';
import { SecuritiesSettingsSection } from './admin/securities-settings-section.js';
import { TaxIncentivesSection } from './admin/tax-incentives-section.js';
import { BusinessHeader } from './business-header.js';
import { getBusinessRoles, isBusinessTabEnabled } from './business-tabs.js';
import { ChartsSection } from './client/charts-section.js';
import { ContractsSection } from './client/contracts-section.js';
import { IntegrationsSection } from './client/integrations-section.js';
import { ConfigurationsSection } from './configurations-section.js';
import { ContactInfoSection } from './contact-info-section.js';
import { DocumentsSection } from './documents-section.js';
import { SecuritySection } from './security-section.js';
import { TransactionsSection } from './transactions-section.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment BusinessPage on Business {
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
    ...ClientIntegrationsSection
    ...BusinessHeader
    ...BusinessContactSection
    ...BusinessConfigurationSection
    ...BusinessAdminSection
  }
`;

interface Props {
  data?: FragmentType<typeof BusinessPageFragmentDoc>;
  refetchBusiness?: () => Promise<void>;
}

export default function Business({ data, refetchBusiness }: Props): ReactElement {
  const business = getFragmentData(BusinessPageFragmentDoc, data);

  if (!business) {
    return <div>Business not found</div>;
  }

  const roles = getBusinessRoles(business);

  const tabs: EntityTab<BusinessTab>[] = [
    {
      value: 'contact',
      label: BUSINESS_TAB_LABELS.contact,
      icon: Building2,
      content: <ContactInfoSection data={business} refetchBusiness={refetchBusiness} />,
    },
    {
      value: 'config',
      label: BUSINESS_TAB_LABELS.config,
      icon: Settings,
      content: <ConfigurationsSection data={business} refetchBusiness={refetchBusiness} />,
    },
    {
      value: 'charges',
      label: BUSINESS_TAB_LABELS.charges,
      icon: DollarSign,
      content: (
        <EntityChargesSection
          entityId={business.id}
          description="Recurring and one-time charges for this business"
        />
      ),
    },
    {
      value: 'transactions',
      label: BUSINESS_TAB_LABELS.transactions,
      icon: ArrowLeftRight,
      content: <TransactionsSection businessId={business.id} />,
    },
    {
      value: 'documents',
      label: BUSINESS_TAB_LABELS.documents,
      icon: FileText,
      content: <DocumentsSection businessId={business.id} />,
    },
    {
      value: 'ledger',
      label: BUSINESS_TAB_LABELS.ledger,
      icon: Notebook,
      content: <LedgerSection entityId={business.id} defaultYear="all" />,
    },
    {
      value: 'balance',
      label: BUSINESS_TAB_LABELS.balance,
      icon: ChartLine,
      content: (
        <BalanceSection
          entityId={business.id}
          fullscreenHref={ROUTES.BUSINESSES.DETAIL_LEDGER(business.id)}
          defaultYear="all"
        />
      ),
    },
    {
      value: 'security',
      label: BUSINESS_TAB_LABELS.security,
      icon: CandlestickChart,
      enabled: isBusinessTabEnabled('security', roles),
      // Keyed so another security starts from "All accounts", not this one's pick.
      content: <SecuritySection key={business.id} businessId={business.id} />,
    },
    {
      value: 'contracts',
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
      content: 'clientInfo' in business && (
        <IntegrationsSection data={business} refetchBusiness={refetchBusiness} />
      ),
    },
    {
      value: 'charts',
      label: BUSINESS_TAB_LABELS.charts,
      icon: TrendingUp,
      enabled: isBusinessTabEnabled('charts', roles),
      // Reachable by a link only: it has never had a trigger.
      listed: false,
      content: <ChartsSection />,
    },
    {
      value: 'accounts',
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
          <AdminBusinessSection data={business} refetchBusiness={refetchBusiness} />
          <SecuritiesSettingsSection adminBusinessId={business.id} />
          <DepreciationSettingsSection adminBusinessId={business.id} />
          <TaxIncentivesSection adminBusinessId={business.id} />
        </div>
      ),
    },
    {
      value: 'admin-config',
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
      header={<BusinessHeader data={business} />}
      tabs={tabs}
      defaultTab={BUSINESS_DEFAULT_TAB}
    />
  );
}
