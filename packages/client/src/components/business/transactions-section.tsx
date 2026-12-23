import { graphql } from 'react-relay';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card.js';
import { t } from '../../i18n/index.js';
import type { TransactionsSectionQuery } from '../../relay/__generated__/TransactionsSectionQuery.graphql.js';
import { prefetchSectionQuery, useSectionQuery } from '../../relay/section-query.js';
import { asUrqlFragment } from '../../relay/shared-fragment-data.js';
import { TransactionsTable } from '../transactions-table';
import { DownloadCSV } from '../transactions-table/download-csv';

const transactionsSectionQuery = graphql`
  query TransactionsSectionQuery($businessId: UUID!) {
    transactionsByFinancialEntity(financialEntityID: $businessId) {
      id
      ...sharedFragments_TransactionForTransactionsTableFields @relay(mask: false)
      ...sharedFragments_TransactionToDownloadForTransactionsTableFields @relay(mask: false)
    }
  }
`;
interface Props {
  businessId: string;
}

/** Fetches the tab's transactions before it opens (see `prefetchSectionQuery`). */
export function prefetchTransactionsSection(businessId: string): Promise<void> | null {
  return prefetchSectionQuery<TransactionsSectionQuery>(transactionsSectionQuery, { businessId });
}

export function TransactionsSection({ businessId }: Props) {
  const [{ data, fetching }] = useSectionQuery<TransactionsSectionQuery>(transactionsSectionQuery, {
    businessId,
  });

  if (fetching) {
    return <div>{t('Loading transactions...')}</div>;
  }

  return (
    <Card>
      <CardHeader className="flex w-full justify-between items-center">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>{t('Transactions')}</CardTitle>
            <CardDescription>{t('Complete transaction history for this business')}</CardDescription>
          </div>
        </div>
        <DownloadCSV rawTransactions={asUrqlFragment(data?.transactionsByFinancialEntity ?? [])} />
      </CardHeader>
      <CardContent>
        <div className="rounded-md border">
          <TransactionsTable
            transactionsProps={asUrqlFragment(data?.transactionsByFinancialEntity ?? [])}
          />
        </div>
      </CardContent>
    </Card>
  );
}
