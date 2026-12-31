import { Fragment, useState, type ReactElement } from 'react';
import { ChevronDown, ChevronRight, Send, Trash2 } from 'lucide-react';
import { Link } from 'react-router';
import {
  EmployeeExpenseSource,
  NetSuiteDocumentPurpose,
  NetSuiteDocumentRecord,
  NetSuiteSyncState,
} from '../../../gql/schema-types.js';
import { formatTimelessDate, type TimelessDateString } from '../../../helpers/dates.js';
import { t, tc } from '../../../i18n/index.js';
import { serverText } from '../../../i18n/server-text.js';
import type { NetsuiteDocumentsQuery$data } from '../../../relay/__generated__/NetsuiteDocumentsQuery.graphql.js';
import { ROUTES } from '../../../router/routes.js';
import { Badge } from '../../ui/badge.js';
import { Button } from '../../ui/button.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { NetSuiteState } from '../netsuite-parts.js';

export type NetSuiteDocumentRow = NetsuiteDocumentsQuery$data['netSuiteDocuments'][number];

const day = (date: string | null | undefined) =>
  date ? formatTimelessDate(date as TimelessDateString) : '–';

/** What the record is, in the words of whoever keeps the books */
export function documentKind(
  document: Pick<NetSuiteDocumentRow, 'recordType' | 'purpose' | 'chargedCompanyName'>,
): string {
  if (document.purpose === NetSuiteDocumentPurpose.Excess) {
    return t('Excess expenses');
  }
  if (document.purpose === NetSuiteDocumentPurpose.Recharge) {
    return t('Charged to {company}', { company: document.chargedCompanyName ?? '' });
  }
  return document.recordType === NetSuiteDocumentRecord.ExpenseReport
    ? t('Expense report')
    : t('Journal entry');
}

/** Whether it can be given up: NetSuite does not have it, or no longer does */
function isRemovable({ syncState }: NetSuiteDocumentRow): boolean {
  return syncState !== NetSuiteSyncState.Synced;
}

/** The expense reports and entries, each with the expenses in it. */
export function DocumentsTable({
  documents,
  busy,
  onResend,
  onRemove,
}: {
  documents: readonly NetSuiteDocumentRow[];
  busy: boolean;
  onResend: (document: NetSuiteDocumentRow) => void;
  onRemove: (document: NetSuiteDocumentRow) => void;
}): ReactElement {
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-10" />
          <TableHead>{t('Date')}</TableHead>
          <TableHead>{t('Employee')}</TableHead>
          <TableHead>{t('Trip')}</TableHead>
          <TableHead>{tc('document', 'Record')}</TableHead>
          <TableHead>{t('In NetSuite')}</TableHead>
          <TableHead>{t('Due')}</TableHead>
          <TableHead className="text-end rtl:text-start">{t('Total')}</TableHead>
          <TableHead className="text-end rtl:text-start">{t('Still open')}</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>
        {documents.map(document => {
          const isOpen = openId === document.id;
          const isFailed = document.syncState === NetSuiteSyncState.Failed;
          return (
            <Fragment key={document.id}>
              <TableRow>
                <TableCell>
                  {document.expenses.length > 0 && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7"
                      aria-expanded={isOpen}
                      aria-label={
                        isOpen
                          ? t('Hide the expenses of {name}', { name: document.employeeName })
                          : t('Show the expenses of {name}', { name: document.employeeName })
                      }
                      onClick={() => setOpenId(isOpen ? null : document.id)}
                    >
                      {isOpen ? (
                        <ChevronDown className="size-4" />
                      ) : (
                        <ChevronRight className="size-4 rtl:rotate-180" />
                      )}
                    </Button>
                  )}
                </TableCell>
                <TableCell>
                  <bdi>{day(document.date)}</bdi>
                </TableCell>
                <TableCell className="font-medium">{document.employeeName}</TableCell>
                <TableCell>
                  <DocumentTrips document={document} />
                </TableCell>
                <TableCell>
                  {documentKind(document)}
                  {document.source === EmployeeExpenseSource.Netsuite && (
                    <p className="text-xs text-hc-fg-2">{t('Entered in NetSuite')}</p>
                  )}
                </TableCell>
                <TableCell>
                  <NetSuiteState document={document} />
                  <DocumentStatus document={document} />
                </TableCell>
                <TableCell>
                  <bdi>{day(document.dueDate)}</bdi>
                </TableCell>
                <TableCell className="text-end rtl:text-start">
                  <bdi dir="ltr">{document.total?.formatted ?? '–'}</bdi>
                </TableCell>
                <TableCell className="text-end rtl:text-start">
                  <bdi dir="ltr">{document.open?.formatted ?? '–'}</bdi>
                </TableCell>
                <TableCell>
                  <div className="flex justify-end gap-1">
                    {document.source === EmployeeExpenseSource.Accounter && !document.paidAt && (
                      <Button
                        variant={isFailed ? 'default' : 'ghost'}
                        size="sm"
                        disabled={busy}
                        onClick={() => onResend(document)}
                      >
                        <Send className="size-4 rtl:-scale-x-100" />
                        {t('Send again')}
                      </Button>
                    )}
                    {isRemovable(document) && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        disabled={busy}
                        onClick={() => onRemove(document)}
                        aria-label={t('Remove the record of {name}', {
                          name: document.employeeName,
                        })}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
              {document.error && (
                <TableRow className="hover:bg-transparent">
                  <TableCell />
                  <TableCell colSpan={9} className="pt-0 whitespace-normal text-red-800">
                    {serverText(document.error)}
                  </TableCell>
                </TableRow>
              )}
              {document.warning && (
                <TableRow className="hover:bg-transparent">
                  <TableCell />
                  <TableCell colSpan={9} className="pt-0 whitespace-normal text-amber-800">
                    {serverText(document.warning)}
                  </TableCell>
                </TableRow>
              )}
              {isOpen && <DocumentExpenses document={document} />}
            </Fragment>
          );
        })}
      </TableBody>
    </Table>
  );
}

/** The trip of a record. One that was entered in NetSuite can mix trips and office expenses. */
export function tripsOf(
  document: Pick<NetSuiteDocumentRow, 'businessTripId' | 'businessTripName'> & {
    expenses: ReadonlyArray<
      Pick<NetSuiteDocumentRow['expenses'][number], 'businessTripId' | 'businessTripName'>
    >;
  },
): { trips: Array<{ id: string; name: string }>; hasOffice: boolean } {
  const trips = new Map<string, string>();
  for (const { businessTripId, businessTripName } of [document, ...document.expenses]) {
    if (businessTripId) {
      trips.set(businessTripId, businessTripName ?? businessTripId);
    }
  }
  return {
    trips: [...trips].map(([id, name]) => ({ id, name })),
    hasOffice:
      !document.businessTripId &&
      (trips.size === 0 || document.expenses.some(({ businessTripId }) => !businessTripId)),
  };
}

function DocumentTrips({ document }: { document: NetSuiteDocumentRow }): ReactElement {
  const { trips, hasOffice } = tripsOf(document);
  return (
    <div className="flex flex-col">
      {trips.map(({ id, name }) => (
        <Link
          key={id}
          to={ROUTES.BUSINESS_TRIPS.DETAIL(id)}
          className="text-blue-700 hover:underline"
        >
          <bdi>{name}</bdi>
        </Link>
      ))}
      {hasOffice && <span className="text-hc-fg-2">{t('Office')}</span>}
    </div>
  );
}

function DocumentStatus({ document }: { document: NetSuiteDocumentRow }): ReactElement | null {
  if (document.paidAt) {
    return (
      <p className="mt-1">
        <Badge variant="outline" className="border-transparent bg-green-100 text-green-900">
          {t('Paid on {date}', { date: day(document.paidAt) })}
        </Badge>
      </p>
    );
  }
  // NetSuite's own words, which the bookkeeper sees there too
  return document.netSuiteStatus ? (
    <p className="text-xs text-hc-fg-2">
      <bdi>{document.netSuiteStatus}</bdi>
    </p>
  ) : null;
}

function DocumentExpenses({ document }: { document: NetSuiteDocumentRow }): ReactElement {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell />
      <TableCell colSpan={9} className="pt-0">
        <ul className="divide-y rounded-md border text-sm">
          {document.expenses.map(expense => (
            <li key={expense.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2">
              <bdi className="w-20 text-hc-fg-2">{day(expense.date)}</bdi>
              <span className="min-w-32 font-medium">
                {expense.type?.name ?? tc('trip expense', 'Other')}
              </span>
              <span className="min-w-0 flex-1 truncate rtl:text-right" dir="auto">
                {[expense.merchant, expense.description].filter(Boolean).join(' · ')}
              </span>
              {expense.netSuiteBooking?.accountNumber && (
                <bdi className="text-hc-fg-2">{expense.netSuiteBooking.accountNumber}</bdi>
              )}
              <bdi dir="ltr" className="font-medium">
                {expense.amount.formatted}
              </bdi>
            </li>
          ))}
        </ul>
      </TableCell>
    </TableRow>
  );
}
