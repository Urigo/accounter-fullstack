import { useMemo, useState } from 'react';
import { BookCopy, Calendar, Edit, ExternalLink, LinkIcon, Plus } from 'lucide-react';
import { graphql } from 'react-relay';
import { Badge } from '@/components/ui/badge.js';
import { Button } from '@/components/ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card.js';
import {
  formatAmountWithCurrency,
  getDocumentNameFromType,
  standardBillingCycle,
  standardPlan,
} from '@/helpers/index.js';
import { formatCompactNumber } from '@/helpers/numbers.js';
import { numericDateLocale, t } from '../../../i18n/index.js';
import type { ContractsSectionQuery } from '../../../relay/__generated__/ContractsSectionQuery.graphql.js';
import { prefetchSectionQuery, useSectionQuery } from '../../../relay/section-query.js';
import { ContractFormPanel, type ContractFormTarget } from '../../contracts/contract-form-panel.js';
import { IssueDocumentFromContractModal } from './issue-document-from-contract-button.js';

const contractsSectionQuery = graphql`
  query ContractsSectionQuery($clientId: UUID!) {
    contractsByClient(clientId: $clientId) {
      id
      client {
        id
        originalBusiness {
          id
          name
        }
      }
      purchaseOrders
      startDate
      endDate
      amount {
        raw
        currency
      }
      billingCycle
      isActive
      product
      documentType
      remarks
      plan
      msCloud
      operationsLimit
    }
  }
`;

interface Props {
  clientId: string;
}

/** Fetches the client's contracts before the tab opens (see `prefetchSectionQuery`). */
export function prefetchContractsSection(clientId: string): Promise<void> | null {
  return prefetchSectionQuery<ContractsSectionQuery>(contractsSectionQuery, { clientId });
}

export function ContractsSection({ clientId }: Props) {
  const [{ data, fetching }, refetch] = useSectionQuery<ContractsSectionQuery>(
    contractsSectionQuery,
    {
      clientId,
    },
  );

  const [form, setForm] = useState<ContractFormTarget | null>(null);

  const contracts = useMemo(() => {
    return [...(data?.contractsByClient ?? [])].sort(
      (a, b) => new Date(b.startDate).getTime() - new Date(a.startDate).getTime(),
    );
  }, [data?.contractsByClient]);

  if (fetching) {
    return <div>{t('Loading contracts...')}</div>;
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>{t('Contracts')}</CardTitle>
            <CardDescription>
              {t('Current and past contracts sorted by start date')}
            </CardDescription>
          </div>
          <Button size="sm" onClick={() => setForm({ mode: 'new', client: { id: clientId } })}>
            <Plus className="size-4" />
            {t('New Contract')}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {contracts.map(contract => (
          <ContractCard key={contract.id} contract={contract} onOpenForm={setForm} />
        ))}
      </CardContent>
      {form && (
        <ContractFormPanel
          target={form}
          onClose={() => setForm(null)}
          onSaved={() => void refetch()}
        />
      )}
    </Card>
  );
}

function ContractCard({
  contract,
  onOpenForm,
}: {
  contract: ContractsSectionQuery['response']['contractsByClient'][number];
  onOpenForm: (target: ContractFormTarget) => void;
}) {
  const isActive = !!contract.isActive;

  return (
    <div key={contract.id} className="rounded-lg border p-4 space-y-4">
      <div className="flex items-start justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h4 className="font-semibold">{contract.product}</h4>
            <Badge variant={isActive ? 'default' : 'secondary'}>
              {contract.isActive ? t('Active') : t('Inactive')}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground font-mono">{contract.id}</p>
        </div>
        <div>
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('Edit Contract')}
            onClick={() => onOpenForm({ mode: 'edit', contract })}
          >
            <Edit className="size-5" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('Duplicate Contract')}
            onClick={() => onOpenForm({ mode: 'duplicate', contract })}
          >
            <BookCopy className="size-5" />
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => onOpenForm({ mode: 'renew', contract })}
          >
            {t('Renew')}
          </Button>
          <IssueDocumentFromContractModal contractId={contract.id} />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-0">
          <p className="text-sm text-muted-foreground flex items-center gap-1">
            <Calendar className="h-3 w-3" />
            {t('Contract Period')}
          </p>
          <p className="text-sm font-medium">
            {new Date(contract.startDate).toLocaleDateString(numericDateLocale)} →{' '}
            {new Date(contract.endDate).toLocaleDateString(numericDateLocale)}
          </p>
        </div>

        <div className="space-y-0">
          <p className="text-sm text-muted-foreground">{t('PO Numbers')}</p>
          <p className="text-sm font-medium font-mono">
            {contract.purchaseOrders.toReversed()[0] ?? ''}
          </p>
          {contract.purchaseOrders.length > 1 && (
            <div className="space-x-1">
              {contract.purchaseOrders
                .toReversed()
                .slice(1)
                .map(po => (
                  <span key={po} className="text-xs font-thin font-mono">
                    {po}
                  </span>
                ))}
            </div>
          )}
        </div>

        <div className="space-y-0">
          <p className="text-sm text-muted-foreground">{t('Payment')}</p>
          <p className="text-sm font-medium">
            <bdi dir="ltr">
              {formatAmountWithCurrency(contract.amount.raw, contract.amount.currency)}
            </bdi>
          </p>
        </div>

        <div className="space-y-0">
          <p className="text-sm text-muted-foreground">{t('Billing Cycle')}</p>
          <p className="text-sm font-medium">{standardBillingCycle(contract.billingCycle)}</p>
        </div>

        <div className="space-y-0">
          <p className="text-sm text-muted-foreground">{t('Subscription Plan')}</p>
          <p className="text-sm font-medium">
            {contract.plan ? standardPlan(contract.plan) : t('N/A')}
          </p>
        </div>

        <div className="space-y-0">
          <p className="text-sm text-muted-foreground">{t('Operations limit / month')}</p>
          <p
            className="text-sm font-medium"
            title={t('{count} operations a month', {
              count: contract.operationsLimit.toLocaleString(),
            })}
          >
            {formatCompactNumber(contract.operationsLimit as unknown as bigint)}
          </p>
        </div>

        <div className="space-y-0">
          <p className="text-sm text-muted-foreground">{t('Document Type')}</p>
          <p className="text-sm font-medium">{getDocumentNameFromType(contract.documentType)}</p>
        </div>
      </div>

      {contract.remarks && (
        <div className="space-y-0">
          <p className="text-sm text-muted-foreground">{t('Remark')}</p>
          <p className="text-sm">{contract.remarks}</p>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {contract.msCloud && (
          <Button variant="outline" size="sm" asChild>
            <a href={contract.msCloud.toString()} target="_blank" rel="noopener noreferrer">
              <LinkIcon className="h-4 w-4 me-2" />
              MS Cloud
              <ExternalLink className="h-3 w-3 ms-1" />
            </a>
          </Button>
        )}
      </div>
    </div>
  );
}
