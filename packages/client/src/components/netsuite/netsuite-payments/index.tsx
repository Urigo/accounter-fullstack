import { useMemo, useState, type ReactElement } from 'react';
import { Banknote, TriangleAlert } from 'lucide-react';
import { graphql } from 'react-relay';
import { Link, useSearchParams } from 'react-router';
import { NetSuitePayableProblem, NetSuitePaymentBatchStatus } from '../../../gql/schema-types.js';
import { formatTimelessDateString } from '../../../helpers/dates.js';
import { ltr, t } from '../../../i18n/index.js';
import type { NetsuitePaymentsBatchesQuery } from '../../../relay/__generated__/NetsuitePaymentsBatchesQuery.graphql.js';
import type { NetsuitePaymentsQuery } from '../../../relay/__generated__/NetsuitePaymentsQuery.graphql.js';
import { RelayProvider } from '../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { ROUTES } from '../../../router/routes.js';
import { LoadErrorAlert } from '../../common/load-error-alert.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../ui/alert.js';
import { Button } from '../../ui/button.js';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '../../ui/empty.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs.js';
import { formatNetSuiteTotals } from '../amounts.js';
import { NetSuitePage } from '../netsuite-page.js';
import { Batches } from './batches.js';
import {
  PAYMENTS_PARAMS,
  paymentsVariables,
  readPaymentsFilters,
  type PaymentsTab,
} from './filters.js';
import { NewBatchDialog } from './new-batch-dialog.js';
import { PayablesTable } from './payables-table.js';
import {
  editProblem,
  matchesSearch,
  ofKind,
  toPay,
  type PayableEdit,
  type PayableKind,
} from './payment-model.js';

const netsuitePaymentsQuery = graphql`
  query NetsuitePaymentsQuery($dueBy: TimelessDate!, $payOn: TimelessDate!) {
    netSuiteOpenPayables(dueBy: $dueBy) {
      id
      type
      number
      date
      dueDate
      entityId
      entityName
      legalName
      isEmployee
      bankAccount
      payableAccountNumber
      currency
      total
      open
      unusedCredit
      memo
      paymentMethod
      withholding(on: $payOn) {
        rate
        certificateUntil
        group
      }
      batchName
      problems
      netSuiteUrl
    }
  }
`;

const netsuitePaymentsBatchesQuery = graphql`
  query NetsuitePaymentsBatchesQuery {
    netSuitePaymentBatches {
      id
      name
      paymentDate
      method
      status
      paymentAccountId
      fileCreatedAt
      postedAt
      totals {
        id
        currency
        amount
        withheld
      }
      items {
        id
        type
        number
        dueDate
        entityName
        legalName
        bankAccount
        currency
        open
        withholdingRate
        withheld
        amount
        memo
        netSuiteUrl
        paymentUrl
        error
      }
    }
    netSuiteSettings {
      id
      subsidiaryId
      paymentAccountId
      masavInstitutionCode
      masavSenderCode
      accounts {
        id
        number
        name
        type
        subsidiaryIds
        isInactive
      }
    }
  }
`;

const NOBODY: ReadonlySet<string> = new Set();
const NO_EDITS: ReadonlyMap<string, PayableEdit> = new Map();

function NetSuitePaymentsScreen(): ReactElement {
  const [params, setParams] = useSearchParams();
  const filters = readPaymentsFilters(params);
  const today = formatTimelessDateString(new Date());
  const [open, refreshOpen] = useSectionQuery<NetsuitePaymentsQuery>(
    netsuitePaymentsQuery,
    paymentsVariables(filters),
    { quiet: true, keepPreviousData: true },
  );
  const [batches, refreshBatches] = useSectionQuery<NetsuitePaymentsBatchesQuery>(
    netsuitePaymentsBatchesQuery,
    {},
    { quiet: true },
  );
  const [chosen, setChosen] = useState<ReadonlySet<string>>(NOBODY);
  const [edits, setEdits] = useState<ReadonlyMap<string, PayableEdit>>(NO_EDITS);
  const [making, setMaking] = useState(false);

  const all = open.data?.netSuiteOpenPayables;
  const shown = useMemo(
    () => ofKind(all ?? [], filters.kind).filter(payable => matchesSearch(payable, filters.search)),
    [all, filters.kind, filters.search],
  );
  // what was chosen stays chosen when a filter hides it, and the bar says how many there are
  const paid = (all ?? []).filter(({ id }) => chosen.has(id));
  const hasProblem = paid.some(payable => editProblem(payable, edits.get(payable.id)) !== null);
  const settings = batches.data?.netSuiteSettings;
  const waiting = (batches.data?.netSuitePaymentBatches ?? []).filter(
    ({ status }) =>
      status === NetSuitePaymentBatchStatus.Draft ||
      status === NetSuitePaymentBatchStatus.FileCreated,
  ).length;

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

  function choose(ids: readonly string[], isChosen: boolean): void {
    const next = new Set(chosen);
    for (const id of ids) {
      if (isChosen) {
        next.add(id);
      } else {
        next.delete(id);
      }
    }
    setChosen(next);
  }

  function reload(): void {
    void refreshOpen();
    void refreshBatches();
  }

  return (
    <NetSuitePage
      title={t('Pay open bills')}
      description={t(
        'What is owed in NetSuite: choose what to pay, make the file for the bank, and tell NetSuite it was paid.',
      )}
    >
      <Tabs
        value={filters.tab}
        onValueChange={value =>
          setFilter(PAYMENTS_PARAMS.tab, (value as PaymentsTab) === 'open' ? null : value)
        }
      >
        <TabsList>
          <TabsTrigger value="open">{t('What is owed')}</TabsTrigger>
          <TabsTrigger value="batches">
            {waiting === 0
              ? t('Batches')
              : waiting === 1
                ? t('Batches (1 waiting)')
                : t('Batches ({count} waiting)', { count: waiting })}
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {filters.tab === 'open' ? (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="due-by">{t('Due by')}</Label>
              <Input
                id="due-by"
                type="date"
                className="w-40"
                value={filters.dueBy}
                onChange={event => setFilter(PAYMENTS_PARAMS.dueBy, event.target.value || null)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pay-on">{t('Payment date')}</Label>
              <Input
                id="pay-on"
                type="date"
                className="w-40"
                value={filters.payOn}
                onChange={event => setFilter(PAYMENTS_PARAMS.payOn, event.target.value || null)}
              />
            </div>
            <Tabs
              value={filters.kind}
              onValueChange={value =>
                setFilter(PAYMENTS_PARAMS.kind, (value as PayableKind) === 'all' ? null : value)
              }
            >
              <TabsList>
                <TabsTrigger value="all">{t('Everyone')}</TabsTrigger>
                <TabsTrigger value="vendors">{t('Vendors')}</TabsTrigger>
                <TabsTrigger value="employees">{t('Employees')}</TabsTrigger>
              </TabsList>
            </Tabs>
            <Input
              type="search"
              className="w-56"
              value={filters.search}
              onChange={event => setFilter(PAYMENTS_PARAMS.search, event.target.value || null)}
              placeholder={t('Name, number or note')}
              aria-label={t('Search what is owed')}
            />
          </div>
          <LoadErrorAlert error={open.error} title={t('Could not read what is owed')} />
          {settings && !settings.paymentAccountId && (
            <p className="text-sm">
              <Link to={ROUTES.NETSUITE.SETTINGS} className="text-blue-700 hover:underline">
                {t('Choose the account that payments are usually made from')}
              </Link>
            </p>
          )}
          {all?.some(({ problems }) =>
            problems.includes(NetSuitePayableProblem.CertificateUnreadable),
          ) && (
            <Alert className="border-amber-300 bg-amber-50">
              <TriangleAlert className="size-4" />
              <AlertTitle>
                {t('Accounter cannot see the withholding certificates of vendors')}
              </AlertTitle>
              <AlertDescription>
                <p>
                  {t(
                    'So what is withheld goes by the group of each vendor. In NetSuite, give the integration role permission to view the custom record {record}.',
                    { record: ltr('Israeli WHT Certificates') },
                  )}
                </p>
              </AlertDescription>
            </Alert>
          )}
          {open.fetching && !open.data && (
            <div className="flex justify-center">
              <AccounterBarSpinner />
            </div>
          )}
          {all &&
            (shown.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>{t('Nothing to pay')}</EmptyTitle>
                  <EmptyDescription>
                    {t('No open bill or expense in NetSuite is due by this day.')}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <PayablesTable
                payables={shown}
                chosen={chosen}
                edits={edits}
                today={today}
                payOn={filters.payOn}
                onChoose={choose}
                onEdit={(id, edit) => setEdits(new Map(edits).set(id, edit))}
              />
            ))}
          {paid.length > 0 && (
            <div className="sticky bottom-4 z-10 flex flex-wrap items-center gap-4 rounded-lg border bg-hc-surface px-4 py-3 shadow-lg">
              <p className="me-auto text-sm">
                <span className="font-medium">
                  {paid.length === 1 ? t('1 chosen') : t('{count} chosen', { count: paid.length })}
                </span>{' '}
                {!hasProblem && (
                  <bdi dir="ltr">
                    {formatNetSuiteTotals(
                      paid.map(payable => ({
                        amount: toPay(payable, edits.get(payable.id)).amount,
                        currency: payable.currency,
                      })),
                    )}
                  </bdi>
                )}
              </p>
              <Button variant="outline" onClick={() => setChosen(NOBODY)}>
                {t('Clear')}
              </Button>
              <Button disabled={hasProblem || !settings} onClick={() => setMaking(true)}>
                <Banknote className="size-4" />
                {t('Make a payment batch')}
              </Button>
            </div>
          )}
        </>
      ) : (
        <>
          <LoadErrorAlert error={batches.error} title={t('Could not load the batches')} />
          {batches.fetching && !batches.data && (
            <div className="flex justify-center">
              <AccounterBarSpinner />
            </div>
          )}
          {batches.data &&
            (batches.data.netSuitePaymentBatches.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>{t('No payment batches yet')}</EmptyTitle>
                  <EmptyDescription>
                    {t('Choose what to pay from what is owed, and make a batch of it.')}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <Batches batches={batches.data.netSuitePaymentBatches} onChange={reload} />
            ))}
        </>
      )}

      {making && settings && (
        <NewBatchDialog
          payables={paid}
          edits={edits}
          accounts={settings.accounts}
          settings={{
            subsidiaryId: settings.subsidiaryId ?? null,
            paymentAccountId: settings.paymentAccountId ?? null,
          }}
          batchNames={(batches.data?.netSuitePaymentBatches ?? []).map(({ name }) => name)}
          paymentDate={filters.payOn}
          onPaymentDateChange={date => setFilter(PAYMENTS_PARAMS.payOn, date || null)}
          rates={{ loading: open.fetching, error: open.error }}
          onClose={() => setMaking(false)}
          onCreated={() => {
            setChosen(NOBODY);
            setEdits(NO_EDITS);
            setFilter(PAYMENTS_PARAMS.tab, 'batches');
            reload();
          }}
        />
      )}
    </NetSuitePage>
  );
}

/** Paying the open bills of vendors and the expenses of employees that NetSuite keeps. */
export function NetSuitePayments(): ReactElement {
  return (
    <RelayProvider>
      <NetSuitePaymentsScreen />
    </RelayProvider>
  );
}
