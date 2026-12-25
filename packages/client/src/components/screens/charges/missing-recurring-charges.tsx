import { useContext, useMemo, type ReactElement } from 'react';
import { AlertTriangle } from 'lucide-react';
import { graphql } from 'react-relay';
import { Link } from 'react-router';
import { formatTimelessDate } from '../../../helpers/dates.js';
import { missingRecurringChargesVariables } from '../../../helpers/recurring-charges.js';
import { t } from '../../../i18n/index.js';
import { UserContext } from '../../../providers/index.js';
import type { MissingRecurringChargesQuery } from '../../../relay/__generated__/MissingRecurringChargesQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { ROUTES } from '../../../router/routes.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../ui/alert.js';
import { Badge } from '../../ui/badge.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';

const missingRecurringChargesQuery = graphql`
  query MissingRecurringChargesQuery($fromDate: TimelessDate) {
    missingRecurringCharges(fromDate: $fromDate) {
      id
      kind
      cadence
      expectedDate
      usualAmount {
        formatted
      }
      counterparty {
        id
        name
      }
      lastCharge {
        id
        minEventDate
        minDocumentsDate
      }
    }
  }
`;

type Row = MissingRecurringChargesQuery['response']['missingRecurringCharges'][number];

const CADENCE_LABELS: Record<Row['cadence'], string> = {
  MONTHLY: t('Monthly'),
  BIMONTHLY: t('Every two months'),
  QUARTERLY: t('Quarterly'),
  YEARLY: t('Yearly'),
};

const KIND_LABELS: Record<Row['kind'], string> = {
  NO_CHARGE: t('No charge'),
  NO_DOCUMENT: t('No document'),
};

/** What the link to the last charge says: the charge that lacks a document, or the last payment. */
function lastChargeLabel({ kind, lastCharge }: Row): string {
  const day = lastCharge.minEventDate ?? lastCharge.minDocumentsDate;
  if (!day) {
    return t('Open charge');
  }
  const date = formatTimelessDate(day);
  return kind === 'NO_DOCUMENT'
    ? t('Paid on {date}, no document', { date })
    : t('Last paid on {date}', { date });
}

/**
 * Recurring vendors with an expected period that has no charge, or whose charge has no document
 * (`Query.missingRecurringCharges`, where the rule is written down). Read-only: each row links to
 * the vendor and to its last charge, which is where the missing document gets attached.
 *
 * Only the periods after the ledger lock are listed, as in the header's count of charges to fix.
 */
export function MissingRecurringCharges(): ReactElement {
  const { userContext } = useContext(UserContext);
  const variables = useMemo(
    () => missingRecurringChargesVariables(userContext?.context.ledgerLock),
    [userContext?.context.ledgerLock],
  );
  const [{ data, fetching, error }] = useSectionQuery<MissingRecurringChargesQuery>(
    missingRecurringChargesQuery,
    variables,
  );
  const rows = data?.missingRecurringCharges ?? [];

  return (
    <PageLayout
      title={t('Missing Recurring Charges')}
      description={t(
        'Vendors that bill on a regular cadence, and the periods where their charge or its document has not arrived',
      )}
    >
      {error && !data && (
        <Alert variant="destructive">
          <AlertTriangle className="size-4" />
          <AlertTitle>{t('Could not load the missing recurring charges')}</AlertTitle>
          <AlertDescription>{error.message}</AlertDescription>
        </Alert>
      )}

      {fetching && !data ? (
        <div className="flex justify-center">
          <AccounterBarSpinner />
        </div>
      ) : (
        data && (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('Vendor')}</TableHead>
                  <TableHead>{t('Cadence')}</TableHead>
                  <TableHead>{t('Missing')}</TableHead>
                  <TableHead>{t('Expected on')}</TableHead>
                  <TableHead className="text-end">{t('Usual amount')}</TableHead>
                  <TableHead>{t('Last charge')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-8 text-center text-gray-500">
                      {t('No recurring vendor is missing a charge or a document.')}
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map(row => (
                    <TableRow key={row.id} data-testid="missing-recurring-row">
                      <TableCell>
                        <Link
                          to={ROUTES.BUSINESSES.DETAIL(row.counterparty.id)}
                          className="font-medium text-blue-700 hover:underline"
                        >
                          <bdi>{row.counterparty.name}</bdi>
                        </Link>
                      </TableCell>
                      <TableCell>{CADENCE_LABELS[row.cadence]}</TableCell>
                      <TableCell>
                        <Badge variant={row.kind === 'NO_CHARGE' ? 'destructive' : 'secondary'}>
                          {KIND_LABELS[row.kind]}
                        </Badge>
                      </TableCell>
                      <TableCell>{formatTimelessDate(row.expectedDate)}</TableCell>
                      <TableCell className="text-end tabular-nums" dir="ltr">
                        {row.usualAmount.formatted}
                      </TableCell>
                      <TableCell>
                        <Link
                          to={ROUTES.CHARGES.DETAIL(row.lastCharge.id)}
                          className="text-blue-700 hover:underline"
                        >
                          {lastChargeLabel(row)}
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        )
      )}

      <p className="max-w-3xl text-sm text-muted-foreground">
        {t(
          'A vendor is recurring when its payments repeat on the same day every month, two months, quarter or year. A period is listed once its expected day has passed, counted up to the last import of the account that pays the vendor. A vendor that stopped charging drops off the list.',
        )}
        {variables.fromDate && (
          <>
            {' '}
            {t('Showing periods since {date}, after the ledger lock.', {
              date: formatTimelessDate(variables.fromDate, 'dd/MM/yyyy'),
            })}
          </>
        )}
      </p>
    </PageLayout>
  );
}
