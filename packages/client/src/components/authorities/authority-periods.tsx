import type { ReactElement } from 'react';
import { graphql } from 'react-relay';
import { useSearchParams } from 'react-router';
import { formatTimelessDate } from '../../helpers/dates.js';
import { t, tc } from '../../i18n/index.js';
import { serverText } from '../../i18n/server-text.js';
import type { AuthorityPeriodsQuery } from '../../relay/__generated__/AuthorityPeriodsQuery.graphql.js';
import { useSectionQuery } from '../../relay/section-query.js';
import { LoadErrorAlert } from '../common/load-error-alert.js';
import { AccounterBarSpinner } from '../ui/accounter-spinner.js';
import { Badge } from '../ui/badge.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table.js';
import { Amount } from './amount.js';
import { AuthorityDifferenceCell } from './authority-difference.js';
import {
  FIGURE_LABELS,
  FORM_LABELS,
  FREQUENCY_LABELS,
  labelOf,
  PERIOD_FLAG_LABELS,
} from './helpers.js';

const periodsQuery = graphql`
  query AuthorityPeriodsQuery($id: UUID!, $year: Int) {
    authorityAccount(id: $id) {
      id
      periods(year: $year) {
        id
        year
        years
        form
        frequency
        openDifferences
        rows {
          periodFrom
          periodTo
          authorityAmount
          booksAmount
          booksNote
          figures {
            name
            authority
            books
          }
          filedAt
          daysLate
          flags
          difference {
            ...AuthorityDifference_difference
          }
        }
      }
    }
  }
`;

/** `01/2026` for a month, `01–02/2026` for two. */
export function periodLabel(from: string, to: string): string {
  const [year, fromMonth] = from.split('-');
  const toMonth = to.split('-')[1];
  return fromMonth === toMonth ? `${fromMonth}/${year}` : `${fromMonth}–${toMonth}/${year}`;
}

/** The year an address asks for, when it is a year. */
export function parsePeriodsYear(value: string | null): number | null {
  const year = Number(value);
  return value && Number.isInteger(year) && year > 1990 && year < 2200 ? year : null;
}

/**
 * The reports of one year, period by period: what the authority holds for each against what the
 * books say it should be. It loads on its own, because the books are asked month by month.
 */
export function AuthorityPeriods({
  accountId,
  canDecide,
  onChanged,
}: {
  accountId: string;
  canDecide: boolean;
  onChanged: () => void;
}): ReactElement {
  const [searchParams, setSearchParams] = useSearchParams();
  const year = parsePeriodsYear(searchParams.get('year'));
  const [{ data, fetching, error }, refetch] = useSectionQuery<AuthorityPeriodsQuery>(
    periodsQuery,
    { id: accountId, year },
    { keepPreviousData: true, quiet: true },
  );
  const periods = data?.authorityAccount?.periods;

  if (!periods) {
    return (
      <div className="flex flex-col items-center gap-4 py-8">
        <LoadErrorAlert error={error} title={t('Could not load the reports')} />
        {fetching && <AccounterBarSpinner />}
      </div>
    );
  }
  if (!periods.form) {
    return <p className="py-6 text-sm text-hc-fg-2">{t('This file has no periodic reports.')}</p>;
  }

  const changed = (): void => {
    void refetch();
    onChanged();
  };

  return (
    <div className="flex flex-col gap-4">
      <LoadErrorAlert error={error} title={t('Could not load the reports')} />
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2">
          <span className="font-medium">{t('Year')}</span>
          <select
            className="h-8 rounded-md border border-gray-200 bg-white px-2 text-sm"
            value={periods.year}
            onChange={event =>
              setSearchParams(
                previous => {
                  const next = new URLSearchParams(previous);
                  next.set('year', event.target.value);
                  return next;
                },
                { replace: true },
              )
            }
          >
            {[...new Set([periods.year, ...periods.years])]
              .sort((a, b) => b - a)
              .map(value => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
          </select>
        </label>
        <span className="text-hc-fg-2">
          {labelOf(FORM_LABELS, periods.form)}
          {periods.frequency && ` · ${labelOf(FREQUENCY_LABELS, periods.frequency)}`}
        </span>
        {fetching && <AccounterBarSpinner className="h-3" />}
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('Period')}</TableHead>
            <TableHead className="text-end">{t('At the authority')}</TableHead>
            <TableHead className="text-end">{tc('authority', 'In the books')}</TableHead>
            <TableHead>{t('Figures')}</TableHead>
            <TableHead>{t('Filed on')}</TableHead>
            <TableHead>{t('Difference')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {periods.rows.map(row => (
            <TableRow key={row.periodFrom}>
              <TableCell className="align-top font-medium">
                <bdi dir="ltr">{periodLabel(row.periodFrom, row.periodTo)}</bdi>
                <div className="mt-1 flex flex-wrap gap-1">
                  {row.flags.map(flag => (
                    <Badge key={flag} variant="outline" className="font-normal">
                      {labelOf(PERIOD_FLAG_LABELS, flag)}
                    </Badge>
                  ))}
                </div>
              </TableCell>
              <TableCell className="text-end align-top">
                <Amount value={row.authorityAmount} />
              </TableCell>
              <TableCell className="text-end align-top">
                <Amount value={row.booksAmount} />
                {row.booksNote && (
                  <p className="max-w-xs text-start text-xs text-hc-fg-2" dir="auto">
                    {serverText(row.booksNote)}
                  </p>
                )}
              </TableCell>
              <TableCell className="align-top text-xs">
                {row.figures.map(figure => (
                  <p key={figure.name}>
                    {labelOf(FIGURE_LABELS, figure.name)}: <Amount value={figure.authority} />
                    {' / '}
                    <Amount value={figure.books} />
                  </p>
                ))}
              </TableCell>
              <TableCell className="align-top">
                {row.filedAt && <bdi dir="ltr">{formatTimelessDate(row.filedAt)}</bdi>}
                {!!row.daysLate && row.daysLate > 0 && (
                  <p className="text-xs text-amber-800">
                    {t('{days} days late', { days: row.daysLate })}
                  </p>
                )}
              </TableCell>
              <TableCell className="align-top">
                <AuthorityDifferenceCell
                  difference={row.difference}
                  accountId={accountId}
                  subject={t('The report of {period}', {
                    period: periodLabel(row.periodFrom, row.periodTo),
                  })}
                  canDecide={canDecide}
                  onChanged={changed}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-xs text-hc-fg-2">
        {t('Figures show the amount at the authority, then the amount in the books.')}
      </p>
    </div>
  );
}
