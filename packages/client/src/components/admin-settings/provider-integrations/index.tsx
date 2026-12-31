import type { ReactElement } from 'react';
import { ProviderKey } from '@/gql/schema-types.js';
import { useProviderCredentials } from '@/hooks/use-provider-credentials.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { DeelCard } from './deel-card.js';
import { GreenInvoiceCard } from './green-invoice-card.js';
import { NetSuiteCard } from './netsuite-card.js';

export function ProviderIntegrations(): ReactElement {
  const { data, fetching, refetch } = useProviderCredentials();

  if (fetching) {
    return (
      <div className="flex justify-center p-8">
        <AccounterBarSpinner />
      </div>
    );
  }

  const greenInvoiceStatus = data?.find(s => s.provider === ProviderKey.GreenInvoice);
  const deelStatus = data?.find(s => s.provider === ProviderKey.Deel);
  const netSuiteStatus = data?.find(s => s.provider === ProviderKey.Netsuite);

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <GreenInvoiceCard status={greenInvoiceStatus} onSuccess={refetch} />
      <DeelCard status={deelStatus} onSuccess={refetch} />
      <NetSuiteCard status={netSuiteStatus} onSuccess={refetch} />
    </div>
  );
}
