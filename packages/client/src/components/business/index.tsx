import { useContext, useEffect, type ReactElement } from 'react';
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
  Wallet,
  //   TrendingUp,
} from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs.js';
import { getFragmentData, type FragmentType } from '@/gql/index.js';
import { FiltersContext } from '@/providers/filters-context.js';
import { BusinessPageFragmentDoc } from '../../gql/graphql.js';
import { ProviderIntegrations } from '../admin-settings/provider-integrations/index.js';
import { useEntityTab } from '../financial-entity/use-entity-tab.js';
import { AdminBusinessSection } from './admin/admin-business-section.js';
import { DepreciationSettingsSection } from './admin/depreciation-settings-section.js';
import { FinancialAccountsSection } from './admin/financial-account-section.js';
import { SecuritiesSettingsSection } from './admin/securities-settings-section.js';
import { BalanceSection } from './balance-section.js';
import { BusinessHeader } from './business-header.js';
import { ChargesSection } from './charges-section.js';
import { ChartsSection } from './client/charts-section.js';
import { ContractsSection } from './client/contracts-section.js';
import { IntegrationsSection } from './client/integrations-section.js';
import { ConfigurationsSection } from './configurations-section.js';
import { ContactInfoSection } from './contact-info-section.js';
import { DocumentsSection } from './documents-section.js';
import { LedgerSection } from './ledger-section.js';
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

const COMMON_TABS = [
  'contact',
  'config',
  'charges',
  'transactions',
  'documents',
  'ledger',
  'balance',
] as const;
const SECURITY_TABS = ['security'] as const;
// `charts` has content but no trigger (it is commented out below); a link can still reach it.
const CLIENT_TABS = ['contracts', 'integrations', 'charts'] as const;
const ADMIN_TABS = ['accounts', 'admin', 'admin-config'] as const;

type BusinessTab =
  | (typeof COMMON_TABS)[number]
  | (typeof SECURITY_TABS)[number]
  | (typeof CLIENT_TABS)[number]
  | (typeof ADMIN_TABS)[number];

interface Props {
  data?: FragmentType<typeof BusinessPageFragmentDoc>;
  refetchBusiness?: () => Promise<void>;
}

export default function Business({ data, refetchBusiness }: Props): ReactElement {
  const business = getFragmentData(BusinessPageFragmentDoc, data);
  const { setFiltersContext } = useContext(FiltersContext);

  useEffect(() => {
    setFiltersContext(null);
  }, [setFiltersContext]);

  const isClient = !!business && 'clientInfo' in business && !!business.clientInfo;
  const isAdmin = !!business && 'adminInfo' in business && !!business.adminInfo;
  const isSecurity = !!business && 'securityInfo' in business && !!business.securityInfo;

  const allowedTabs: readonly BusinessTab[] = [
    ...COMMON_TABS,
    ...(isSecurity ? SECURITY_TABS : []),
    ...(isClient ? CLIENT_TABS : []),
    ...(isAdmin ? ADMIN_TABS : []),
  ];
  const [activeTab, setTab] = useEntityTab(allowedTabs, 'contact');

  // Only the triggers rendered below emit a value, and each is an allowed tab.
  const handleTabChange = (value: string) => setTab(value as BusinessTab);

  if (!business) {
    return <div>Business not found</div>;
  }

  return (
    <div className="min-h-screen bg-background">
      <BusinessHeader data={business} />

      <main className="container mx-auto px-4 py-6 md:px-6 lg:px-8 max-w-7xl">
        <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
          <TabsList className="grid w-full lg:grid-cols-8 sm:grid-cols-4 grid-cols-8 mb-6 h-auto gap-1 bg-muted/50 p-1">
            <TabsTrigger
              value="contact"
              className="flex items-center gap-2 data-[state=active]:bg-background"
            >
              <Building2 className="h-4 w-4" />
              <span className="hidden sm:inline">Contact</span>
            </TabsTrigger>
            <TabsTrigger
              value="config"
              className="flex items-center gap-2 data-[state=active]:bg-background"
            >
              <Settings className="h-4 w-4" />
              <span className="hidden sm:inline">Config</span>
            </TabsTrigger>
            <TabsTrigger
              value="charges"
              className="flex items-center gap-2 data-[state=active]:bg-background"
            >
              <DollarSign className="h-4 w-4" />
              <span className="hidden sm:inline">Charges</span>
            </TabsTrigger>
            <TabsTrigger
              value="transactions"
              className="flex items-center gap-2 data-[state=active]:bg-background"
            >
              <ArrowLeftRight className="h-4 w-4" />
              <span className="hidden sm:inline">Transactions</span>
            </TabsTrigger>
            <TabsTrigger
              value="documents"
              className="flex items-center gap-2 data-[state=active]:bg-background"
            >
              <FileText className="h-4 w-4" />
              <span className="hidden sm:inline">Documents</span>
            </TabsTrigger>
            <TabsTrigger
              value="ledger"
              className="flex items-center gap-2 data-[state=active]:bg-background"
            >
              <Notebook className="h-4 w-4" />
              <span className="hidden sm:inline">Ledger</span>
            </TabsTrigger>
            <TabsTrigger
              value="balance"
              className="flex items-center gap-2 data-[state=active]:bg-background"
            >
              <ChartLine className="h-4 w-4" />
              <span className="hidden sm:inline">Balance</span>
            </TabsTrigger>
            {isSecurity && (
              <TabsTrigger
                value="security"
                className="flex items-center gap-2 data-[state=active]:bg-background"
              >
                <CandlestickChart className="h-4 w-4" />
                <span className="hidden sm:inline">Security</span>
              </TabsTrigger>
            )}
            {isClient && (
              <>
                <TabsTrigger
                  value="contracts"
                  className="flex items-center gap-2 data-[state=active]:bg-background"
                >
                  <FileCheck className="h-4 w-4" />
                  <span className="hidden sm:inline">Contracts</span>
                </TabsTrigger>
                <TabsTrigger
                  value="integrations"
                  className="flex items-center gap-2 data-[state=active]:bg-background"
                >
                  <Plug className="h-4 w-4" />
                  <span className="hidden sm:inline">Integrations</span>
                </TabsTrigger>
                {/* <TabsTrigger
                  value="charts"
                  className="flex items-center gap-2 data-[state=active]:bg-background"
                >
                  <TrendingUp className="h-4 w-4" />
                  <span className="hidden sm:inline">Charts</span>
                </TabsTrigger> */}
              </>
            )}
            {isAdmin && (
              <>
                <TabsTrigger
                  value="accounts"
                  className="flex items-center gap-2 data-[state=active]:bg-background"
                >
                  <Wallet className="h-4 w-4" />
                  <span className="hidden sm:inline">Accounts</span>
                </TabsTrigger>
                <TabsTrigger
                  value="admin"
                  className="flex items-center gap-2 data-[state=active]:bg-background"
                >
                  <Shield className="h-4 w-4" />
                  <span className="hidden sm:inline">Admin</span>
                </TabsTrigger>

                <TabsTrigger
                  value="admin-config"
                  className="flex items-center gap-2 data-[state=active]:bg-background"
                >
                  <Shield className="h-4 w-4" />
                  <span className="hidden sm:inline">Admin Config</span>
                </TabsTrigger>
              </>
            )}
          </TabsList>

          <TabsContent value="contact" className="mt-0">
            <ContactInfoSection data={business} refetchBusiness={refetchBusiness} />
          </TabsContent>

          <TabsContent value="config" className="mt-0">
            <ConfigurationsSection data={business} refetchBusiness={refetchBusiness} />
          </TabsContent>

          <TabsContent value="charges" className="mt-0">
            <ChargesSection businessId={business.id} />
          </TabsContent>

          <TabsContent value="transactions" className="mt-0">
            <TransactionsSection businessId={business.id} />
          </TabsContent>

          <TabsContent value="documents" className="mt-0">
            <DocumentsSection businessId={business.id} />
          </TabsContent>

          <TabsContent value="ledger" className="mt-0">
            <LedgerSection businessId={business.id} />
          </TabsContent>

          <TabsContent value="balance" className="mt-0">
            <BalanceSection businessId={business.id} />
          </TabsContent>

          {isSecurity && (
            <TabsContent value="security" className="mt-0">
              {/* Keyed so another security starts from "All accounts", not this one's pick. */}
              <SecuritySection key={business.id} businessId={business.id} />
            </TabsContent>
          )}

          {isClient && (
            <>
              <TabsContent value="contracts" className="mt-0">
                <ContractsSection clientId={business.id} />
              </TabsContent>

              <TabsContent value="integrations" className="mt-0">
                <IntegrationsSection data={business} refetchBusiness={refetchBusiness} />
              </TabsContent>

              <TabsContent value="charts" className="mt-0">
                <ChartsSection />
              </TabsContent>
            </>
          )}

          {isAdmin && (
            <>
              <TabsContent value="accounts" className="mt-0">
                <FinancialAccountsSection adminId={business.id} />
              </TabsContent>
              <TabsContent value="admin" className="mt-0">
                <div className="flex flex-col gap-4">
                  <AdminBusinessSection data={business} refetchBusiness={refetchBusiness} />
                  <SecuritiesSettingsSection adminBusinessId={business.id} />
                  <DepreciationSettingsSection adminBusinessId={business.id} />
                </div>
              </TabsContent>
              <TabsContent value="admin-config" className="mt-0">
                <ProviderIntegrations />
              </TabsContent>
            </>
          )}
        </Tabs>
      </main>
    </div>
  );
}
