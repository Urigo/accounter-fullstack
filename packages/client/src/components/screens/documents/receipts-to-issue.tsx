import { useCallback, useContext, useEffect, useMemo, useState, type ReactElement } from 'react';
import { ReceiptText } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from 'urql';
import { ReceiptsToIssueDocument } from '../../../gql/graphql.js';
import { formatTimelessDate, formatTimelessDateString } from '../../../helpers/dates.js';
import { useOnDocumentIssued } from '../../../hooks/use-on-document-issued.js';
import { ltr, t } from '../../../i18n/index.js';
import { UserContext } from '../../../providers/index.js';
import { ROUTES } from '../../../router/routes.js';
import { PreviewDocumentModal } from '../../common/modals/preview-document-modal.js';
import {
  awaitingSince,
  byPaymentAwaitingReceipt,
  nextChargeIds,
  receiptsToIssueFilter,
} from '../../documents/receipts-to-issue/receipts-to-issue.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../ui/alert.js';
import { Badge } from '../../ui/badge.js';
import { Button } from '../../ui/button.js';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '../../ui/empty.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query ReceiptsToIssue($filters: ChargeFilter) {
    charges(filters: $filters, first: 500) {
      totalCount
      edges {
        node {
          id
          ownerId
          owner {
            id
            name
          }
          counterparty {
            id
            name
          }
          userDescription
          totalAmount {
            formatted
          }
          transactions {
            id
            effectiveDate
            isFee
            sourceDescription
          }
          metadata {
            paymentsAwaitingReceipt {
              id
              effectiveDate
              amount {
                formatted
              }
            }
          }
        }
      }
    }
  }
`;

/** The search parameter the header's badge sets to open the oldest charge's preview on arrival. */
const OPEN_PARAM = 'open';

/**
 * The income charges waiting for a receipt, oldest payment first, each with a button that opens
 * the preview of its receipt. Receipts are numbered in the order they are issued and dated by the
 * day the payment arrived, so they go from the top: the first charge of each business is marked
 * as the next one. Opened from the header with `?open=next`, the page opens that preview at once.
 */
export function ReceiptsToIssuePage(): ReactElement {
  const { userContext } = useContext(UserContext);
  const ledgerLock = userContext?.context.ledgerLock;
  const filters = useMemo(
    () => receiptsToIssueFilter(ledgerLock, formatTimelessDateString(new Date())),
    [ledgerLock],
  );
  const [{ data, fetching, error }, refetch] = useQuery({
    query: ReceiptsToIssueDocument,
    variables: { filters },
  });
  const reload = useCallback(() => refetch({ requestPolicy: 'network-only' }), [refetch]);
  useOnDocumentIssued(reload);

  const charges = useMemo(
    () => byPaymentAwaitingReceipt(data?.charges.edges.map(edge => edge.node) ?? []),
    [data],
  );
  const next = useMemo(() => nextChargeIds(charges), [charges]);
  const severalBusinesses = useMemo(
    () => new Set(charges.map(charge => charge.ownerId)).size > 1,
    [charges],
  );

  const [previewChargeId, setPreviewChargeId] = useState<string | null>(null);

  const [params, setParams] = useSearchParams();
  const openNext = params.get(OPEN_PARAM) === 'next';
  useEffect(() => {
    if (!openNext || fetching || !data) {
      return;
    }
    if (charges[0]) {
      setPreviewChargeId(charges[0].id);
    }
    setParams({}, { replace: true });
  }, [openNext, fetching, data, charges, setParams]);

  const totalCount = data?.charges.totalCount ?? 0;

  return (
    <PageLayout
      title={t('Receipts to Issue')}
      description={t(
        'Income with no receipt yet, oldest payment first. Receipts are numbered in the order they are issued, so issue them from the top.',
      )}
      headerActions={
        <Button variant="outline" asChild>
          <Link to={ROUTES.CHARGES.ALL(filters)}>{t('Open in All Charges')}</Link>
        </Button>
      }
    >
      {error && (
        <Alert variant="destructive">
          <AlertTitle>{t('Could not load the income waiting for a receipt')}</AlertTitle>
          <AlertDescription>{error.message}</AlertDescription>
        </Alert>
      )}
      {fetching && !data && <AccounterBarSpinner />}
      {data && charges.length === 0 && (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ReceiptText />
            </EmptyMedia>
            <EmptyTitle>{t('Nothing to issue')}</EmptyTitle>
            <EmptyDescription>
              {t('Every payment in the last year has its receipt.')}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {charges.length > 0 && (
        <>
          {totalCount > charges.length && (
            <p className="text-sm text-muted-foreground">
              {t('Showing the oldest {shown} of {total}.', {
                shown: charges.length,
                total: totalCount,
              })}
            </p>
          )}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Paid on')}</TableHead>
                {severalBusinesses && <TableHead>{t('Business')}</TableHead>}
                <TableHead>{t('Client')}</TableHead>
                <TableHead>{t('Description')}</TableHead>
                <TableHead className="text-end rtl:text-start">{t('Amount')}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {charges.map(charge => {
                const date = awaitingSince(charge);
                const awaiting = charge.metadata?.paymentsAwaitingReceipt ?? [];
                // Part of the charge already has its receipt: show what is left, and of how much
                const partlyReceipted =
                  awaiting.length > 0 &&
                  awaiting.length < charge.transactions.filter(tx => !tx.isFee).length;
                const isNext = next.has(charge.id);
                const description =
                  charge.userDescription ??
                  charge.transactions.find(transaction => !transaction.isFee)?.sourceDescription ??
                  '';
                return (
                  <TableRow key={charge.id} data-next={isNext || undefined}>
                    <TableCell className="whitespace-nowrap">
                      {date ? formatTimelessDate(date, 'dd/MM/yyyy') : '—'}
                    </TableCell>
                    {severalBusinesses && <TableCell>{charge.owner.name}</TableCell>}
                    <TableCell>{charge.counterparty?.name ?? '—'}</TableCell>
                    <TableCell className="max-w-md truncate" title={description}>
                      <Link to={ROUTES.CHARGES.DETAIL(charge.id)} className="hover:underline">
                        {description || t('Open charge')}
                      </Link>
                    </TableCell>
                    <TableCell className="text-end rtl:text-start whitespace-nowrap">
                      {partlyReceipted ? (
                        <>
                          <bdi dir="ltr">
                            {awaiting.map(payment => payment.amount.formatted).join(' + ')}
                          </bdi>
                          <div className="text-xs text-muted-foreground">
                            {t('left of {total}', {
                              total: ltr(charge.totalAmount?.formatted ?? '—'),
                            })}
                          </div>
                        </>
                      ) : (
                        <bdi dir="ltr">{charge.totalAmount?.formatted ?? '—'}</bdi>
                      )}
                    </TableCell>
                    <TableCell className="text-end whitespace-nowrap">
                      {isNext && (
                        <Badge variant="secondary" className="me-2">
                          {t('Next')}
                        </Badge>
                      )}
                      <Button
                        size="sm"
                        variant={isNext ? 'default' : 'outline'}
                        title={
                          isNext
                            ? undefined
                            : t(
                                'An older payment still waits for its receipt: issuing this one first numbers it before that one',
                              )
                        }
                        onClick={() => setPreviewChargeId(charge.id)}
                      >
                        {t('Preview & issue')}
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </>
      )}
      {previewChargeId && (
        <PreviewDocumentModal
          key={previewChargeId}
          chargeId={previewChargeId}
          open
          setOpen={open => {
            if (!open) {
              setPreviewChargeId(null);
            }
          }}
          onIssued={() => setPreviewChargeId(null)}
        />
      )}
    </PageLayout>
  );
}
