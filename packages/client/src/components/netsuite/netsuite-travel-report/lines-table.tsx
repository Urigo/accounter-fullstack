import type { ReactElement } from 'react';
import { formatTimelessDate, type TimelessDateString } from '../../../helpers/dates.js';
import { t, tc } from '../../../i18n/index.js';
import { Badge } from '../../ui/badge.js';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '../../ui/table.js';
import { formatNetSuiteAmount } from '../amounts.js';
import { NetSuiteLink } from '../netsuite-parts.js';
import type { LineGroup } from './group-lines.js';

/** The costs of a trip, an event or a person, with a running balance, as bookkeepers read a ledger. */
export function LinesTable({
  group,
  tripNames,
}: {
  group: LineGroup;
  /** The trip of every line, when the lines are not under their trips */
  tripNames?: ReadonlyMap<string, string>;
}): ReactElement {
  // what was charged repeats the debit, unless it was in another currency
  const isForeign = (line: LineGroup['lines'][number]) => line.currency !== line.booksCurrency;
  const hasForeign = group.lines.some(isForeign);
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('Date')}</TableHead>
          {tripNames && <TableHead>{t('Trip')}</TableHead>}
          <TableHead>{t('Account')}</TableHead>
          <TableHead>{tc('document', 'Record')}</TableHead>
          <TableHead>{t('Name')}</TableHead>
          <TableHead>{t('Note')}</TableHead>
          {hasForeign && <TableHead className="text-end rtl:text-start">{t('Charged')}</TableHead>}
          <TableHead className="text-end rtl:text-start">{t('Debit')}</TableHead>
          <TableHead className="text-end rtl:text-start">{t('Credit')}</TableHead>
          <TableHead className="text-end rtl:text-start">{t('Balance')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {group.lines.map(line => (
          <TableRow key={line.id}>
            <TableCell>
              <bdi>{formatTimelessDate(line.date as TimelessDateString)}</bdi>
            </TableCell>
            {tripNames && (
              <TableCell>
                {line.tripId ? (
                  <bdi>{tripNames.get(line.tripId) ?? line.tripId}</bdi>
                ) : line.isMissingTrip ? (
                  <Badge
                    variant="outline"
                    className="border-transparent bg-amber-100 text-amber-900"
                  >
                    {t('No trip')}
                  </Badge>
                ) : (
                  <span className="text-hc-fg-2">{t('Office')}</span>
                )}
              </TableCell>
            )}
            <TableCell className={tripNames ? 'max-w-40 2xl:max-w-56' : 'max-w-48 2xl:max-w-64'}>
              <p
                className="truncate rtl:text-right"
                dir="auto"
                title={line.accountName ?? undefined}
              >
                {[line.accountNumber, line.accountName].filter(Boolean).join(' ')}
              </p>
            </TableCell>
            <TableCell>
              <p className="flex items-center gap-2">
                {line.transactionType}
                <NetSuiteLink url={line.netSuiteUrl} label={line.transactionNumber} />
              </p>
            </TableCell>
            <TableCell className="max-w-32 2xl:max-w-48">
              <p
                className="truncate rtl:text-right"
                dir="auto"
                title={line.entityName ?? undefined}
              >
                {line.entityName ?? '–'}
              </p>
            </TableCell>
            <TableCell className={tripNames ? 'max-w-32 2xl:max-w-64' : 'max-w-44 2xl:max-w-80'}>
              <p className="truncate rtl:text-right" dir="auto" title={line.memo ?? undefined}>
                {line.memo ?? '–'}
              </p>
            </TableCell>
            {hasForeign && (
              <TableCell className="text-end rtl:text-start">
                {isForeign(line) && (
                  <>
                    <bdi dir="ltr">{formatNetSuiteAmount(line.amount, line.currency)}</bdi>
                    {line.exchangeRate != null && (
                      <p className="text-xs text-hc-fg-2">
                        <bdi dir="ltr">{line.exchangeRate}</bdi>
                      </p>
                    )}
                  </>
                )}
              </TableCell>
            )}
            <TableCell className="text-end rtl:text-start">
              <bdi dir="ltr">
                {line.debit ? formatNetSuiteAmount(line.debit, line.booksCurrency) : ''}
              </bdi>
            </TableCell>
            <TableCell className="text-end rtl:text-start">
              <bdi dir="ltr">
                {line.credit ? formatNetSuiteAmount(line.credit, line.booksCurrency) : ''}
              </bdi>
            </TableCell>
            <TableCell className="text-end rtl:text-start">
              <bdi dir="ltr">{formatNetSuiteAmount(line.balance, line.booksCurrency)}</bdi>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter>
        {group.totals.map(total => (
          <TableRow key={total.currency}>
            <TableCell colSpan={5 + (tripNames ? 1 : 0) + (hasForeign ? 1 : 0)}>
              {t('Total')}
            </TableCell>
            <TableCell className="text-end rtl:text-start">
              <bdi dir="ltr">{formatNetSuiteAmount(total.debit, total.currency)}</bdi>
            </TableCell>
            <TableCell className="text-end rtl:text-start">
              <bdi dir="ltr">{formatNetSuiteAmount(total.credit, total.currency)}</bdi>
            </TableCell>
            <TableCell className="text-end rtl:text-start">
              <bdi dir="ltr">{formatNetSuiteAmount(total.balance, total.currency)}</bdi>
            </TableCell>
          </TableRow>
        ))}
      </TableFooter>
    </Table>
  );
}
