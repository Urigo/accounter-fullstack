import { useCallback, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { useSearchParams } from 'react-router';
import { formatMonthYear } from '../../../../helpers/dates.js';
import { firstDayOf, readBillingMonth } from '../../../../helpers/months.js';
import { t } from '../../../../i18n/index.js';
import type { IssueDocumentsQuery } from '../../../../relay/__generated__/IssueDocumentsQuery.graphql.js';
import { RelayProvider } from '../../../../relay/relay-provider.js';
import { prefetchSectionQuery, useSectionQuery } from '../../../../relay/section-query.js';
import { ROUTES } from '../../../../router/routes.js';
import { MonthSwitcher } from '../../../common/month-switcher.js';
import { PageLayout } from '../../../layout/page-layout.js';
import { TableSkeleton } from '../../../layout/page-skeleton.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Button } from '../../../ui/button.js';
import { BillingOverview } from './billing-overview.js';

/** The page's query, which its route loader starts (`issueDocumentsLoader`). */
const issueDocumentsQuery = graphql`
  query IssueDocumentsQuery($issueMonth: TimelessDate!) {
    contractsBilling(issueMonth: $issueMonth) {
      id
      ...BillingOverview_billing
    }
  }
`;

const prefetchMonth = (month: string): void =>
  void prefetchSectionQuery<IssueDocumentsQuery>(issueDocumentsQuery, {
    issueMonth: firstDayOf(month),
  });

/** What the clients with a contract are billed for a month: what was issued, and what is left. */
export const IssueDocuments = (): ReactElement => (
  <RelayProvider>
    <IssueDocumentsContent />
  </RelayProvider>
);

const IssueDocumentsContent = (): ReactElement => {
  const [searchParams] = useSearchParams();
  const month = readBillingMonth(searchParams);
  const [year, monthNumber] = month.split('-').map(Number);
  const [{ data, error, fetching }, refetch] = useSectionQuery<IssueDocumentsQuery>(
    issueDocumentsQuery,
    {
      issueMonth: firstDayOf(month),
    },
  );
  const reload = useCallback(() => void refetch(), [refetch]);

  return (
    <PageLayout
      title={t('Issue Monthly Documents')}
      description={t('What clients are billed for {month}, by their contracts', {
        month: formatMonthYear(new Date(year, monthNumber - 1, 1), 'long'),
      })}
      headerActions={
        <MonthSwitcher
          month={month}
          hrefOf={ROUTES.DOCUMENTS.ISSUE_DOCUMENTS_FOR}
          prefetch={prefetchMonth}
        />
      }
    >
      {data ? (
        // What was chosen and edited belongs to its month.
        <BillingOverview
          key={data.contractsBilling.id}
          billing={data.contractsBilling}
          reload={reload}
          reloading={fetching}
        />
      ) : error ? (
        <Alert variant="destructive">
          <AlertTitle>{t("Couldn't prepare the documents")}</AlertTitle>
          <AlertDescription>
            <Button variant="outline" size="sm" onClick={reload}>
              {t('Try again')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <TableSkeleton />
      )}
    </PageLayout>
  );
};
