import { useMemo, useState, type ReactElement } from 'react';
import { PlaneTakeoff, Plus, Send, Trash2, Undo2 } from 'lucide-react';
import { graphql } from 'react-relay';
import { EmployeeExpenseSource, EmployeeExpenseStatus } from '../../../gql/schema-types.js';
import {
  useApproveTeamExpenses,
  useDeleteMyExpense,
  useRejectTeamExpense,
  useSaveMyExpense,
  useSubmitMyExpenses,
} from '../../../hooks/use-my-expenses.js';
import { inOneLine, t } from '../../../i18n/index.js';
import type { MyExpensesQuery } from '../../../relay/__generated__/MyExpensesQuery.graphql.js';
import { RelayProvider } from '../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { LoadErrorAlert } from '../../common/load-error-alert.js';
import { PageLayout } from '../../layout/page-layout.js';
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
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card.js';
import { formatDates, formatTotals } from '../labels.js';
import { SendBackDialog } from '../send-back-dialog.js';
import { ExpenseFormPanel } from './expense-form-panel.js';
import { ExpenseItem } from './expense-item.js';
import { groupByTrip } from './group-by-trip.js';
import { NewTripDialog } from './new-trip-dialog.js';

const myExpensesQuery = graphql`
  query MyExpensesQuery {
    myExpenses {
      employee {
        id
        name
        managerName
      }
      expenses {
        id
        employeeName
        type {
          id
          name
        }
        date
        amount {
          raw
          currency
          formatted
        }
        vat {
          raw
        }
        merchant
        description
        businessTripId
        nights
        flightClass
        businessClassPriceUsd
        rentalDays
        isFuel
        receiptUrl
        receiptImageUrl
        status
        source
        waitsForManager
        managerApprovedAt
        rejectionReason
        paidAt
        possibleDuplicate
      }
      trips {
        id
        businessTripId
        name
        destination {
          id
          name
        }
        destinationCity
        purpose
        fromDate
        toDate
      }
      types {
        id
        name
        scope
        tripCategory
        needsReceipt
      }
      team {
        id
        employeeName
        type {
          id
          name
        }
        date
        amount {
          raw
          currency
          formatted
        }
        merchant
        description
        businessTripName
        nights
        flightClass
        rentalDays
        receiptUrl
        receiptImageUrl
        status
        waitsForManager
        rejectionReason
        paidAt
        possibleDuplicate
        updatedAt
      }
    }
  }
`;

type MyExpensesData = NonNullable<MyExpensesQuery['response']['myExpenses']>;
type Expense = MyExpensesData['expenses'][number];
type TeamExpense = MyExpensesData['team'][number];

/** Whether the employee can still correct it: not once somebody approved it, nor if NetSuite has it. */
function canChange(expense: Expense): boolean {
  return (
    expense.source === EmployeeExpenseSource.Accounter &&
    (expense.status === EmployeeExpenseStatus.Draft ||
      expense.status === EmployeeExpenseStatus.Rejected ||
      (expense.status === EmployeeExpenseStatus.Submitted && !expense.managerApprovedAt))
  );
}

/**
 * What an employee paid for the business: they photograph the receipt, say what it was, and follow
 * it until it is paid back. Their manager approves the expenses of the team here too.
 */
export function MyExpenses(): ReactElement {
  return (
    <RelayProvider>
      <MyExpensesScreen />
    </RelayProvider>
  );
}

function MyExpensesScreen(): ReactElement {
  const [{ data, fetching, error }, refresh] = useSectionQuery<MyExpensesQuery>(
    myExpensesQuery,
    {},
    { quiet: true },
  );
  const [open, setOpen] = useState<'expense' | 'trip' | null>(null);
  // the trip a new expense was added from
  const [ofTrip, setOfTrip] = useState<string | null>(null);
  const mine = data?.myExpenses;
  const canAdd = !!mine && mine.types.length > 0;

  function addExpense(businessTripId: string | null = null): void {
    setOfTrip(businessTripId);
    setOpen('expense');
  }

  return (
    <PageLayout
      title={t('My Expenses')}
      description={t('What you paid for the business, until it is paid back.')}
      headerActions={
        canAdd ? (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen('trip')}>
              <PlaneTakeoff className="size-4" />
              {t('New trip')}
            </Button>
            <Button onClick={() => addExpense()}>
              <Plus className="size-4" />
              {t('Add an expense')}
            </Button>
          </div>
        ) : undefined
      }
    >
      <LoadErrorAlert error={error} title={t('Could not load your expenses')} />
      {fetching && !data ? (
        <div className="flex justify-center">
          <AccounterBarSpinner />
        </div>
      ) : mine ? (
        <MyExpensesContent
          mine={mine}
          adding={open === 'expense'}
          addingTo={ofTrip}
          onAdd={addExpense}
          onAdded={() => setOpen(null)}
          onChange={() => void refresh()}
        />
      ) : error ? null : (
        <Card data-testid="no-linked-employee">
          <CardHeader>
            <CardTitle>{t('No expenses here')}</CardTitle>
            <CardDescription>
              {t(
                'Your login is not linked to an employee of this business. Ask its owner to invite you from the settings of the employee expenses.',
              )}
            </CardDescription>
          </CardHeader>
        </Card>
      )}
      {open === 'trip' && (
        <NewTripDialog
          onClose={() => setOpen(null)}
          onOpened={() => {
            setOpen(null);
            void refresh();
          }}
        />
      )}
    </PageLayout>
  );
}

function MyExpensesContent({
  mine,
  adding,
  addingTo,
  onAdd,
  onAdded,
  onChange,
}: {
  mine: MyExpensesData;
  adding: boolean;
  /** The trip the new expense starts on */
  addingTo: string | null;
  onAdd: (businessTripId?: string) => void;
  onAdded: () => void;
  onChange: () => void;
}): ReactElement {
  const { expenses, trips, types, team } = mine;
  const [correcting, setCorrecting] = useState<Expense | null>(null);
  const [deleting, setDeleting] = useState<Expense | null>(null);
  const { fetching: saving, saveMyExpense } = useSaveMyExpense();
  const { fetching: submitting, submitMyExpenses } = useSubmitMyExpenses();
  const { fetching: removing, deleteMyExpense } = useDeleteMyExpense();
  const groups = useMemo(() => groupByTrip(expenses, trips), [expenses, trips]);
  const drafts = expenses.filter(({ status }) => status === EmployeeExpenseStatus.Draft);

  async function submit(ids: readonly string[]): Promise<void> {
    if (await submitMyExpenses(ids)) {
      onChange();
    }
  }

  if (types.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t('Not set up yet')}</CardTitle>
          <CardDescription>
            {t('The bookkeeper has not chosen the types of expenses yet, so none can be added.')}
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {team.length > 0 && <TeamExpenses team={team} onChange={onChange} />}

      {expenses.length > 0 && <Totals expenses={expenses} />}

      {drafts.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-gray-50 px-4 py-3 text-sm">
          <p>{t('{count} expenses were saved but not sent yet.', { count: drafts.length })}</p>
          <Button
            size="sm"
            disabled={submitting}
            onClick={() => void submit(drafts.map(({ id }) => id))}
          >
            <Send className="size-4 rtl:-scale-x-100" />
            {t('Send them all')}
          </Button>
        </div>
      )}

      {expenses.length === 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t('Nothing here yet')}</CardTitle>
            <CardDescription>
              {t(
                'Take a photo of a receipt, and most of the details are filled in from it. On a trip abroad, open the trip first.',
              )}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button onClick={() => onAdd()}>
              <Plus className="size-4" />
              {t('Add your first expense')}
            </Button>
          </CardContent>
        </Card>
      )}

      {groups.map(({ trip, expenses: ofGroup }) => (
        <section key={trip?.id ?? 'office'} className="flex flex-col gap-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <div>
              <h3 className="text-lg font-semibold">{trip ? trip.name : t('Office and local')}</h3>
              {trip && (
                <p className="text-sm text-hc-fg-2">
                  {inOneLine([
                    trip.destinationCity ?? trip.destination?.name,
                    formatDates(trip.fromDate ?? null, trip.toDate ?? null),
                    trip.purpose,
                  ])}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              {ofGroup.length > 0 && (
                <bdi dir="ltr" className="font-medium tabular-nums">
                  {formatTotals(ofGroup.map(({ amount }) => amount))}
                </bdi>
              )}
              {trip && (
                <Button
                  size="icon"
                  variant="outline"
                  className="size-8"
                  aria-label={t('Add an expense to {trip}', { trip: trip.name })}
                  onClick={() => onAdd(trip.businessTripId)}
                >
                  <Plus className="size-4" />
                </Button>
              )}
            </div>
          </div>
          {ofGroup.length === 0 ? (
            <p className="rounded-md border border-dashed px-4 py-3 text-sm text-hc-fg-2">
              {t('No expenses on this trip yet')}
            </p>
          ) : (
            <ul className="divide-y rounded-md border">
              {ofGroup.map(expense => (
                <ExpenseItem
                  key={expense.id}
                  expense={expense}
                  onOpen={canChange(expense) ? () => setCorrecting(expense) : undefined}
                  actions={
                    canChange(expense) && (
                      <>
                        {expense.status !== EmployeeExpenseStatus.Submitted && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={submitting}
                            onClick={() => void submit([expense.id])}
                          >
                            <Send className="size-4 rtl:-scale-x-100" />
                            {t('Send for approval')}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={t('Delete the expense')}
                          onClick={() => setDeleting(expense)}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </>
                    )
                  }
                />
              ))}
            </ul>
          )}
        </section>
      ))}

      {(adding || correcting) && (
        <ExpenseFormPanel
          key={correcting?.id ?? 'new'}
          expense={correcting}
          types={types}
          trips={trips}
          businessTripId={addingTo}
          saving={saving}
          canSaveForLater={correcting?.status !== EmployeeExpenseStatus.Submitted}
          canOpenTrip
          submitLabel={
            correcting?.status === EmployeeExpenseStatus.Submitted
              ? t('Save')
              : t('Send for approval')
          }
          onSave={async ({ input, receipt }, send) => {
            const saved = await saveMyExpense({ input, receipt, submit: send });
            if (saved) {
              onChange();
            }
            return saved;
          }}
          onClose={() => {
            setCorrecting(null);
            onAdded();
          }}
          onTripOpened={onChange}
        />
      )}

      <AlertDialog open={!!deleting} onOpenChange={open => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('Delete this expense?')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('The expense and its receipt are deleted. This cannot be undone.')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={removing}
              onClick={async () => {
                if (deleting && (await deleteMyExpense(deleting.id))) {
                  onChange();
                }
              }}
            >
              {t('Delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** Where the money stands: what waits for somebody, and what is on its way back. */
function Totals({ expenses }: { expenses: readonly Expense[] }): ReactElement {
  const sumOf = (status: EmployeeExpenseStatus): string =>
    formatTotals(expenses.filter(e => e.status === status).map(({ amount }) => amount));
  const tiles = [
    { label: t('Waiting for approval'), total: sumOf(EmployeeExpenseStatus.Submitted) },
    { label: t('Approved, not paid back yet'), total: sumOf(EmployeeExpenseStatus.Approved) },
    { label: t('Paid back'), total: sumOf(EmployeeExpenseStatus.Paid) },
  ];
  return (
    <dl className="grid divide-y rounded-md border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
      {tiles.map(({ label, total }) => (
        <div
          key={label}
          className="flex items-baseline justify-between gap-3 px-4 py-2.5 sm:flex-col sm:justify-start sm:gap-0"
        >
          <dt className="text-sm text-hc-fg-2">{label}</dt>
          <dd className="text-end font-semibold tabular-nums sm:text-start sm:text-lg">
            <bdi dir="ltr">{total || '—'}</bdi>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** What the caller's team sent, for them to approve before the bookkeeper sees to it. */
function TeamExpenses({
  team,
  onChange,
}: {
  team: readonly TeamExpense[];
  onChange: () => void;
}): ReactElement {
  const { fetching: approving, approveTeamExpenses } = useApproveTeamExpenses();
  const { fetching: rejecting, rejectTeamExpense } = useRejectTeamExpense();
  const [sendingBack, setSendingBack] = useState<TeamExpense | null>(null);

  async function approve(expenses: readonly TeamExpense[]): Promise<void> {
    await approveTeamExpenses(expenses);
    // read again when it was refused too: an expense may have changed since
    onChange();
  }

  return (
    <section className="flex flex-col gap-2" data-testid="team-expenses">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-semibold">{t('Waiting for you: your team’s expenses')}</h3>
        {team.length > 1 && (
          <Button size="sm" disabled={approving} onClick={() => void approve(team)}>
            {t('Approve all {count}', { count: team.length })}
          </Button>
        )}
      </div>
      <ul className="divide-y rounded-md border border-amber-300">
        {team.map(expense => (
          <ExpenseItem
            key={expense.id}
            expense={
              expense.businessTripName
                ? {
                    ...expense,
                    merchant: inOneLine([expense.merchant, expense.businessTripName]),
                  }
                : expense
            }
            showEmployee
            actions={
              <>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={rejecting}
                  onClick={() => setSendingBack(expense)}
                >
                  <Undo2 className="size-4" />
                  {t('Send back')}
                </Button>
                <Button size="sm" disabled={approving} onClick={() => void approve([expense])}>
                  {t('Approve')}
                </Button>
              </>
            }
          />
        ))}
      </ul>
      {sendingBack && (
        <SendBackDialog
          employeeName={sendingBack.employeeName}
          sending={rejecting}
          onClose={() => setSendingBack(null)}
          onSend={async reason => {
            if (await rejectTeamExpense({ id: sendingBack.id, reason })) {
              setSendingBack(null);
              onChange();
            }
          }}
        />
      )}
    </section>
  );
}
