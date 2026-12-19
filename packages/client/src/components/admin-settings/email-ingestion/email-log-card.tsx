import { useState, type ReactElement } from 'react';
import { format } from 'date-fns';
import { RefreshCw } from 'lucide-react';
import { graphql } from 'react-relay';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge.js';
import { Button } from '@/components/ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card.js';
import { Label } from '@/components/ui/label.js';
import { Switch } from '@/components/ui/switch.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { useQueryErrorToast } from '@/hooks/use-query-error-toast.js';
import { prefetchSectionQuery, useSectionQuery } from '@/relay/section-query.js';
import { ROUTES } from '@/router/routes.js';
import { t, tc } from '../../../i18n/index.js';
import type { EmailLogCardQuery } from '../../../relay/__generated__/EmailLogCardQuery.graphql.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import {
  describeEmailLogEntry,
  isEmailLogProblem,
  type EmailLogOutcome,
} from './email-log-reason.js';

const emailLogCardQuery = graphql`
  query EmailLogCardQuery(
    $businessId: UUID!
    $filter: EmailIngestionLogFilter
    $limit: Int
    $offset: Int
  ) {
    emailIngestionLog(businessId: $businessId, filter: $filter, limit: $limit, offset: $offset) {
      totalCount
      items {
        id
        correlationId
        receivedAt
        fromAddress
        fromName
        subject
        outcome
        reasonCode
        documentCount
        chargeId
        business {
          id
          name
        }
        treatment {
          skipped
          unreadable
          attachments {
            kept
            dropped
            droppedTypes
            skipped
            skippedTypes
          }
          body
          internalLinks {
            pattern
            status
            httpStatus
            documents
          }
          stripe {
            invoicesFound
            added
            failed
          }
        }
      }
    }
  }
`;

const PAGE_SIZE = 25;

type LogEntry = EmailLogCardQuery['response']['emailIngestionLog']['items'][number];

const OUTCOME_BADGE: Record<
  EmailLogOutcome,
  {
    label: string;
    variant: 'default' | 'secondary' | 'destructive' | 'outline';
    className?: string;
  }
> = {
  INSERTED: {
    label: t('Charge created'),
    variant: 'secondary',
    className: 'bg-green-100 text-green-900 ',
  },
  DUPLICATE: { label: t('Duplicate'), variant: 'outline' },
  IGNORED: { label: t('Skipped'), variant: 'outline' },
  QUARANTINED: { label: t('Not processed'), variant: 'destructive' },
  REJECTED: { label: t('Rejected'), variant: 'destructive' },
};

function OutcomeBadge({ entry }: { entry: LogEntry }): ReactElement {
  if (entry.reasonCode === 'SERVER_ERROR') {
    return <Badge variant="destructive">{t('Failed')}</Badge>;
  }
  if (!entry.outcome) {
    return isEmailLogProblem(entry) ? (
      <Badge variant="destructive">{t('Stuck')}</Badge>
    ) : (
      <Badge variant="outline">{t('Processing')}</Badge>
    );
  }
  const badge = OUTCOME_BADGE[entry.outcome];
  return (
    <Badge variant={badge.variant} className={badge.className}>
      {badge.label}
    </Badge>
  );
}

/**
 * What happened to each email sent to the business's ingest address: whether it became a charge
 * and, when it did not, why. Kept for 180 days.
 */
/** The card's query variables: one page of the log, from the top. */
function emailLogVariables(
  businessId: string,
  problemsOnly: boolean,
  limit: number,
): EmailLogCardQuery['variables'] {
  return { businessId, filter: { problemsOnly }, limit, offset: 0 };
}

/** Fetches the card as it first shows, all emails (see `prefetchSectionQuery`). */
export function prefetchEmailLogCard(businessId: string): Promise<void> | null {
  return prefetchSectionQuery<EmailLogCardQuery>(
    emailLogCardQuery,
    emailLogVariables(businessId, false, PAGE_SIZE),
  );
}

export function EmailLogCard({ businessId }: { businessId: string }): ReactElement {
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);

  const [{ data, fetching, error }, refetch] = useSectionQuery<EmailLogCardQuery>(
    emailLogCardQuery,
    emailLogVariables(businessId, problemsOnly, limit),
    // It reports its own failures (useQueryErrorToast); a new filter or page size keeps the rows
    // in place until the new ones are in.
    { quiet: true, keepPreviousData: true },
  );
  useQueryErrorToast(error, 'email log');

  const items = data?.emailIngestionLog.items ?? [];
  const totalCount = data?.emailIngestionLog.totalCount ?? 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Emails')}</CardTitle>
        <CardDescription>
          {t(
            "What happened to each email sent to this business's ingest address in the last 180 days: whether it became a charge and, when it did not, why.",
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Switch
              id="email-log-problems-only"
              checked={problemsOnly}
              onCheckedChange={checked => {
                setProblemsOnly(checked);
                setLimit(PAGE_SIZE);
              }}
            />
            <Label htmlFor="email-log-problems-only">{t('Problems only')}</Label>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t('Refresh the email log')}
            onClick={() => refetch()}
          >
            <RefreshCw className="size-4" />
          </Button>
        </div>

        {fetching && !data ? (
          <div className="flex justify-center p-4">
            <AccounterBarSpinner />
          </div>
        ) : items.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {problemsOnly ? t('No problems with recent emails.') : t('No emails received yet.')}
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="whitespace-nowrap">{t('Received')}</TableHead>
                <TableHead>{tc('sender', 'From')}</TableHead>
                <TableHead>{t('Subject')}</TableHead>
                <TableHead>{t('Outcome')}</TableHead>
                <TableHead>{t('What happened')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map(entry => (
                <TableRow key={entry.id}>
                  <TableCell className="whitespace-nowrap text-sm">
                    <div>{format(new Date(entry.receivedAt), 'dd/MM/yyyy')}</div>
                    <div className="text-xs text-muted-foreground">
                      {format(new Date(entry.receivedAt), 'HH:mm')}
                    </div>
                  </TableCell>
                  <TableCell className="max-w-40 text-sm">
                    <div className="truncate" title={entry.fromAddress ?? undefined}>
                      {entry.fromName ?? entry.fromAddress ?? '—'}
                    </div>
                    {entry.fromName && entry.fromAddress ? (
                      <div className="truncate text-xs text-muted-foreground">
                        {entry.fromAddress}
                      </div>
                    ) : null}
                    {entry.business ? (
                      <div className="truncate text-xs text-muted-foreground">
                        {t('Recognised as')}{' '}
                        <Link
                          to={ROUTES.BUSINESSES.DETAIL(entry.business.id)}
                          className="text-hc-accent-fg underline-offset-4 hover:underline"
                          title={t('The supplier whose email settings were used')}
                        >
                          {entry.business.name}
                        </Link>
                      </div>
                    ) : null}
                  </TableCell>
                  <TableCell className="max-w-56 min-w-32 text-sm whitespace-normal">
                    <div
                      className="line-clamp-2 wrap-anywhere"
                      dir="auto"
                      title={entry.subject ?? undefined}
                    >
                      {entry.subject ?? '—'}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col items-start gap-1">
                      <OutcomeBadge entry={entry} />
                      {entry.chargeId ? (
                        <Link
                          to={ROUTES.CHARGES.DETAIL(entry.chargeId)}
                          className="text-xs text-hc-accent-fg underline-offset-4 hover:underline"
                        >
                          {t('Open charge')}
                        </Link>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell
                    className="min-w-40 text-sm whitespace-normal wrap-anywhere"
                    title={
                      entry.correlationId
                        ? t('Reference: {id}', { id: entry.correlationId })
                        : undefined
                    }
                  >
                    {describeEmailLogEntry(entry)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        {items.length < totalCount ? (
          <Button
            type="button"
            variant="outline"
            disabled={fetching}
            onClick={() => setLimit(current => current + PAGE_SIZE)}
          >
            {t('Show more ({count} older)', { count: totalCount - items.length })}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}
