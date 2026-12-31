import { useState, type ReactElement } from 'react';
import { ArrowDownToLine, RefreshCw } from 'lucide-react';
import { graphql } from 'react-relay';
import { Link, useSearchParams } from 'react-router';
import {
  EmployeeExpenseSource,
  NetSuiteDocumentPurpose,
  NetSuiteSyncState,
} from '../../../gql/schema-types.js';
import {
  useRefreshNetSuiteDocuments,
  useRemoveNetSuiteDocument,
  useResendNetSuiteDocument,
} from '../../../hooks/use-netsuite-expenses.js';
import { t } from '../../../i18n/index.js';
import type { NetsuiteDocumentsQuery } from '../../../relay/__generated__/NetsuiteDocumentsQuery.graphql.js';
import { RelayProvider } from '../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { ROUTES } from '../../../router/routes.js';
import { ComboBox } from '../../common/inputs/combo-box.js';
import { LoadErrorAlert } from '../../common/load-error-alert.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../ui/alert-dialog.js';
import { Alert, AlertDescription } from '../../ui/alert.js';
import { Button } from '../../ui/button.js';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '../../ui/empty.js';
import { Spinner } from '../../ui/spinner.js';
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs.js';
import { NetSuitePage } from '../netsuite-page.js';
import { DocumentsTable, type NetSuiteDocumentRow } from './documents-table.js';
import {
  DOCUMENTS_PARAMS,
  documentsVariables,
  readDocumentsFilters,
  type DocumentsShown,
} from './filters.js';
import { ImportDialog } from './import-dialog.js';

const netsuiteDocumentsQuery = graphql`
  query NetsuiteDocumentsQuery(
    $filters: NetSuiteDocumentsFilter
    $approved: EmployeeExpensesFilter!
  ) {
    netSuiteDocuments(filters: $filters) {
      id
      recordType
      purpose
      source
      employeeId
      employeeName
      businessTripId
      businessTripName
      chargedCompanyName
      number
      memo
      date
      dueDate
      total {
        raw
        currency
        formatted
      }
      open {
        raw
        currency
        formatted
      }
      syncState
      error
      warning
      netSuiteStatus
      paidAt
      netSuiteUrl
      expenses {
        id
        date
        type {
          id
          name
        }
        merchant
        description
        businessTripId
        businessTripName
        amount {
          raw
          currency
          formatted
        }
        netSuiteBooking {
          accountNumber
        }
      }
    }
    toSend: employeeExpenses(filters: $approved) {
      id
      netSuiteDocument {
        id
      }
    }
    expenseEmployees {
      id
      name
    }
  }
`;

function NetSuiteDocumentsScreen(): ReactElement {
  const [params, setParams] = useSearchParams();
  const filters = readDocumentsFilters(params);
  const [{ data, fetching, error }, refresh] = useSectionQuery<NetsuiteDocumentsQuery>(
    netsuiteDocumentsQuery,
    documentsVariables(filters),
    { quiet: true, keepPreviousData: true },
  );
  const [importing, setImporting] = useState(false);
  const [removed, setRemoved] = useState<NetSuiteDocumentRow | null>(null);
  const { fetching: asking, refreshNetSuiteDocuments } = useRefreshNetSuiteDocuments();
  const { fetching: resending, resendNetSuiteDocument } = useResendNetSuiteDocument();
  const { fetching: removing, removeNetSuiteDocument } = useRemoveNetSuiteDocument();
  const reload = () => void refresh();

  function setFilter(name: string, value: string | null): void {
    setParams(
      current => {
        const next = new URLSearchParams(current);
        if (value) {
          next.set(name, value);
        } else {
          next.delete(name);
        }
        return next;
      },
      { replace: true },
    );
  }

  const run = (action: Promise<boolean>) => void action.then(isDone => isDone && reload());
  const waiting = data?.toSend.filter(({ netSuiteDocument }) => !netSuiteDocument).length ?? 0;
  const failed =
    data?.netSuiteDocuments.filter(({ syncState }) => syncState === NetSuiteSyncState.Failed)
      .length ?? 0;

  return (
    <NetSuitePage
      title={t('Expenses and trips in NetSuite')}
      description={t('What went to NetSuite, what was entered there, and what is still owed.')}
      headerActions={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={() => setImporting(true)}>
            <ArrowDownToLine className="size-4" />
            {t('Bring expenses from NetSuite')}
          </Button>
          <Button
            variant="outline"
            disabled={asking}
            onClick={() => run(refreshNetSuiteDocuments())}
          >
            {asking ? <Spinner /> : <RefreshCw className="size-4" />}
            {t('Check what was paid')}
          </Button>
        </div>
      }
    >
      <LoadErrorAlert error={error} title={t('Could not load the records')} />
      {waiting > 0 && (
        <Alert>
          <AlertDescription>
            <span>
              {waiting === 1
                ? t('1 approved expense did not go to NetSuite yet.')
                : t('{count} approved expenses did not go to NetSuite yet.', {
                    count: waiting,
                  })}{' '}
              <Link
                to={`${ROUTES.EXPENSES.ROOT}?status=approved`}
                className="text-blue-700 hover:underline"
              >
                {t('Choose what to send')}
              </Link>
            </span>
          </AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Tabs
          value={filters.shown}
          onValueChange={value =>
            setFilter(DOCUMENTS_PARAMS.shown, (value as DocumentsShown) === 'open' ? null : value)
          }
        >
          <TabsList>
            <TabsTrigger value="open">{t('Not paid yet')}</TabsTrigger>
            <TabsTrigger value="all">{t('All of the last year')}</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="w-60">
          <ComboBox
            data={(data?.expenseEmployees ?? []).map(({ id, name }) => ({
              value: id,
              label: name,
            }))}
            value={filters.employeeId}
            onChange={value => setFilter(DOCUMENTS_PARAMS.employee, value)}
            placeholder={t('Every employee')}
            clearable
            clearLabel={t('Every employee')}
            triggerProps={{ 'aria-label': t('Employee') }}
          />
        </div>
        {failed > 0 && (
          <p className="text-sm text-red-800">
            {failed === 1
              ? t('NetSuite did not take 1 record')
              : t('NetSuite did not take {count} records', { count: failed })}
          </p>
        )}
      </div>
      {fetching && !data && (
        <div className="flex justify-center">
          <AccounterBarSpinner />
        </div>
      )}
      {data &&
        (data.netSuiteDocuments.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>
                {filters.shown === 'open' ? t('Nothing is waiting to be paid') : t('No records')}
              </EmptyTitle>
              <EmptyDescription>
                {t(
                  'Send approved expenses from the list of employee expenses, or bring in what was entered in NetSuite.',
                )}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <DocumentsTable
            documents={data.netSuiteDocuments}
            busy={resending || removing}
            onResend={({ id }) => void resendNetSuiteDocument(id).then(reload)}
            onRemove={setRemoved}
          />
        ))}
      {importing && <ImportDialog onClose={() => setImporting(false)} onImported={reload} />}
      <AlertDialog open={!!removed} onOpenChange={open => !open && setRemoved(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('Remove this record?')}</AlertDialogTitle>
            <AlertDialogDescription>
              {removed?.source === EmployeeExpenseSource.Netsuite
                ? t(
                    'It was entered in NetSuite and is no longer there. Its expenses are deleted here, with the charges that were made for them.',
                  )
                : removed?.purpose === NetSuiteDocumentPurpose.Excess
                  ? t('It is not in NetSuite. The excess expenses of the trip can be sent again.')
                  : removed?.purpose === NetSuiteDocumentPurpose.Recharge
                    ? t(
                        'It is not in NetSuite. The trip can be charged to a company again in the travel report.',
                      )
                    : t(
                        'It is not in NetSuite. Its expenses stay approved here, and can be sent again.',
                      )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => removed && run(removeNetSuiteDocument(removed.id))}>
              {t('Remove')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </NetSuitePage>
  );
}

/** The expense reports and entries that NetSuite and Accounter share. */
export function NetSuiteDocuments(): ReactElement {
  return (
    <RelayProvider>
      <NetSuiteDocumentsScreen />
    </RelayProvider>
  );
}
