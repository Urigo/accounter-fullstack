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
import { ROUTES, type BusinessTab } from '@/router/routes.js';
import { BusinessPageFragmentDoc } from '../../gql/graphql.js';
import { ProviderIntegrations } from '../admin-settings/provider-integrations/index.js';
import { EntityPageLayout, type EntityTab } from '../financial-entity/entity-page-layout.js';
import { BalanceSection } from '../financial-entity/sections/balance-section.js';
import { EntityChargesSection } from '../financial-entity/sections/charges-section.js';
import { LedgerSection } from '../financial-entity/sections/ledger-section.js';
import { AdminBusinessSection } from './admin/admin-business-section.js';
import { DepreciationSettingsSection } from './admin/depreciation-settings-section.js';
import { FinancialAccountsSection } from './admin/financial-account-section.js';
import { SecuritiesSettingsSection } from './admin/securities-settings-section.js';
import { BusinessHeader } from './business-header.js';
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

  const isClient = 'clientInfo' in business && !!business.clientInfo;
  const isAdmin = 'adminInfo' in business && !!business.adminInfo;
  const isSecurity = 'securityInfo' in business && !!business.securityInfo;

  const tabs: EntityTab<BusinessTab>[] = [
    {
      value: 'contact',
      label: 'Contact',
      icon: Building2,
      content: <ContactInfoSection data={business} refetchBusiness={refetchBusiness} />,
    },
    {
      value: 'config',
      label: 'Config',
      icon: Settings,
      content: <ConfigurationsSection data={business} refetchBusiness={refetchBusiness} />,
    },
    {
      value: 'charges',
      label: 'Charges',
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
      label: 'Transactions',
      icon: ArrowLeftRight,
      content: <TransactionsSection businessId={business.id} />,
    },
    {
      value: 'documents',
      label: 'Documents',
      icon: FileText,
      content: <DocumentsSection businessId={business.id} />,
    },
    {
      value: 'ledger',
      label: 'Ledger',
      icon: Notebook,
      content: <LedgerSection entityId={business.id} defaultYear="all" />,
    },
    {
      value: 'balance',
      label: 'Balance',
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
      label: 'Security',
      icon: CandlestickChart,
      enabled: isSecurity,
      // Keyed so another security starts from "All accounts", not this one's pick.
      content: <SecuritySection key={business.id} businessId={business.id} />,
    },
    {
      value: 'contracts',
      label: 'Contracts',
      icon: FileCheck,
      enabled: isClient,
      content: <ContractsSection clientId={business.id} />,
    },
    {
      value: 'integrations',
      label: 'Integrations',
      icon: Plug,
      enabled: isClient,
      // Its fragment exists on clients only, which `isClient` narrows `business` to.
      content: isClient && (
        <IntegrationsSection data={business} refetchBusiness={refetchBusiness} />
      ),
    },
    {
      value: 'charts',
      label: 'Charts',
      icon: TrendingUp,
      enabled: isClient,
      // Reachable by a link only: it has never had a trigger.
      listed: false,
      content: <ChartsSection />,
    },
    {
      value: 'accounts',
      label: 'Accounts',
      icon: Wallet,
      enabled: isAdmin,
      content: <FinancialAccountsSection adminId={business.id} />,
    },
    {
      value: 'admin',
      label: 'Admin',
      icon: Shield,
      enabled: isAdmin,
      content: (
        <div className="flex flex-col gap-4">
          <AdminBusinessSection data={business} refetchBusiness={refetchBusiness} />
          <SecuritiesSettingsSection adminBusinessId={business.id} />
          <DepreciationSettingsSection adminBusinessId={business.id} />
        </div>
      ),
    },
    {
      value: 'admin-config',
      label: 'Admin Config',
      icon: Shield,
      enabled: isAdmin,
      content: <ProviderIntegrations />,
    },
  ];

  return (
    <EntityPageLayout
      header={<BusinessHeader data={business} />}
      tabs={tabs}
      defaultTab="contact"
    />
  );
}
