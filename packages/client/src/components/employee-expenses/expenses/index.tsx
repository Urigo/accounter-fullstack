import { useMemo, useState, type ReactElement } from 'react';
import { Plus, ReceiptText, Settings } from 'lucide-react';
import { graphql } from 'react-relay';
import { Link, useSearchParams } from 'react-router';
import {
  flexRender,
  useTable,
  type RowSelectionState,
  type SortingState,
} from '@tanstack/react-table';
import { tableFeaturesConfig } from '@/lib/table-features.js';
import { NetSuiteExpenseTarget } from '../../../gql/schema-types.js';
import type { TimelessDateString } from '../../../helpers/dates.js';
import {
  useApproveEmployeeExpenses,
  useMarkEmployeeExpensesPaid,
  useRejectEmployeeExpense,
  useSaveEmployeeExpense,
  useUndoEmployeeExpenseApproval,
} from '../../../hooks/use-employee-expenses.js';
import {
  useSendExpensesToNetSuite,
  useSetExpenseTaxCode,
} from '../../../hooks/use-netsuite-expenses.js';
import { usePayrollRole } from '../../../hooks/use-payroll-role.js';
import { t } from '../../../i18n/index.js';
import type { ExpensesOptionsQuery } from '../../../relay/__generated__/ExpensesOptionsQuery.graphql.js';
import type { ExpensesQuery } from '../../../relay/__generated__/ExpensesQuery.graphql.js';
import { RelayProvider } from '../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { ROUTES } from '../../../router/routes.js';
import { LoadErrorAlert } from '../../common/load-error-alert.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Button } from '../../ui/button.js';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '../../ui/empty.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { canDo, type ExpenseAction } from '../expense-actions.js';
import { ExpenseDetails } from '../expense-details.js';
import { formatTotals } from '../labels.js';
import { ExpenseFormPanel, type FormTrip } from '../my-expenses/expense-form-panel.js';
import { SendBackDialog } from '../send-back-dialog.js';
import {
  ChooseEmployeeDialog,
  MarkPaidDialog,
  SendToNetSuiteDialog,
  TaxCodeDialog,
} from './batch-dialogs.js';
import { expenseColumns, type ExpenseRow } from './columns.js';
import { ExpensesFilterBar } from './filter-bar.js';
import { expensesVariables, readExpensesFilters } from './filters.js';

const expensesQuery = graphql`
  query ExpensesQuery($filters: EmployeeExpensesFilter) {
    employeeExpenses(filters: $filters) {
      id
      employeeId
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
        formatted
      }
      merchant
      description
      businessTripId
      businessTripName
      nights
      flightClass
      businessClassPriceUsd
      rentalDays
      isFuel
      receiptUrl
      receiptImageUrl
      status
      source
      submittedAt
      waitsForManager
      managerApprovedAt
      decidedAt
      rejectionReason
      paidAt
      isMarkedPaid
      possibleDuplicate
      updatedAt
      charge {
        id
      }
      netSuiteTaxCodeId
      netSuiteBooking {
        category
        accountNumber
        accountName
        taxCode
      }
      netSuiteDocument {
        id
        number
        syncState
        netSuiteUrl
      }
    }
  }
`;

/** What the filters and the forms choose from. It does not change with the filters. */
const expensesOptionsQuery = graphql`
  query ExpensesOptionsQuery {
    employeeExpenseTypes {
      id
      name
      scope
      tripCategory
      needsReceipt
      isActive
    }
    expenseEmployees {
      id
      name
      trips {
        id
        businessTripId
        name
        fromDate
        toDate
      }
    }
    netSuiteSettings {
      id
      expenseTarget
      missing
      subsidiaryId
      taxCodes {
        id
        name
        rate
        subsidiaryIds
        isInactive
      }
    }
  }
`;

/** What the form is open for: an expense to correct, or a new one of an employee. */
type FormOf = { employeeId: string; employeeName: string; expense: ExpenseRow | null };

/** An action that asks for something first, and the expenses it is for. */
type Asking = { action: ExpenseAction; expenses: readonly ExpenseRow[] };

const NO_ROWS: readonly ExpenseRow[] = [];

const summaryOf = (expenses: readonly ExpenseRow[]): string =>
  expenses.length === 1
    ? t('1 expense: {total}', { total: formatTotals(expenses.map(({ amount }) => amount)) })
    : t('{count} expenses: {total}', {
        count: expenses.length,
        total: formatTotals(expenses.map(({ amount }) => amount)),
      });

function ExpensesScreen(): ReactElement {
  const { isOwner } = usePayrollRole();
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = useMemo(() => readExpensesFilters(searchParams), [searchParams]);
  const [{ data, fetching, error }, refresh] = useSectionQuery<ExpensesQuery>(
    expensesQuery,
    expensesVariables(filters),
    { quiet: true, keepPreviousData: true },
  );
  const [{ data: options, error: optionsError }, refreshOptions] =
    useSectionQuery<ExpensesOptionsQuery>(expensesOptionsQuery, {}, { quiet: true });

  const [sorting, setSorting] = useState<SortingState>([{ id: 'date', desc: true }]);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const [formOf, setFormOf] = useState<FormOf | null>(null);
  const [choosingEmployee, setChoosingEmployee] = useState(false);
  const [asking, setAsking] = useState<Asking | null>(null);

  const { fetching: saving, saveEmployeeExpense } = useSaveEmployeeExpense();
  const { fetching: approving, approveEmployeeExpenses } = useApproveEmployeeExpenses();
  const { fetching: sendingBack, rejectEmployeeExpense } = useRejectEmployeeExpense();
  const { fetching: undoing, undoEmployeeExpenseApproval } = useUndoEmployeeExpenseApproval();
  const { fetching: markingPaid, markEmployeeExpensesPaid } = useMarkEmployeeExpensesPaid();
  const { fetching: sending, sendExpensesToNetSuite } = useSendExpensesToNetSuite();
  const { fetching: savingTaxCode, setExpenseTaxCode } = useSetExpenseTaxCode();
  const busy =
    approving || sendingBack || undoing || markingPaid || sending || savingTaxCode || saving;

  const netSuiteSettings = options?.netSuiteSettings;
  const netSuite = !!netSuiteSettings;
  const caller = { isOwner, netSuite };

  const columns = useMemo(
    () => expenseColumns({ netSuite, onOpen: expense => setOpenId(expense.id) }),
    [netSuite],
  );
  const expenses = data?.employeeExpenses ?? NO_ROWS;
  const table = useTable({
    features: tableFeaturesConfig,
    data: expenses,
    columns,
    getRowId: expense => expense.id,
    state: { sorting, rowSelection },
    onSortingChange: setSorting,
    onRowSelectionChange: setRowSelection,
  });
  const rows = table.getRowModel().rows.map(row => row.original);
  // the filters may have moved on from what was selected
  const selected = rows.filter(({ id }) => rowSelection[id]);

  const openIndex = rows.findIndex(({ id }) => id === openId);
  const open = rows[openIndex];

  /** After a decision, the next expense of the list that waits for one. */
  function openNextWaiting(): void {
    const next = [...rows.slice(openIndex + 1), ...rows.slice(0, openIndex)].find(expense =>
      canDo('approve', expense, caller),
    );
    setOpenId(next?.id ?? null);
  }

  async function finish(done: Promise<boolean>, { decided = false } = {}): Promise<void> {
    if (!(await done)) {
      // it may be refused because an expense is not any more what the screen shows
      await refresh();
      return;
    }
    setAsking(null);
    setRowSelection({});
    if (decided && open) {
      openNextWaiting();
    }
    await refresh();
  }

  function act(action: ExpenseAction, chosen: readonly ExpenseRow[]): void {
    const possible = chosen.filter(expense => canDo(action, expense, caller));
    const [first] = possible;
    if (!first) {
      return;
    }
    switch (action) {
      case 'approve':
        void finish(approveEmployeeExpenses(possible), { decided: true });
        break;
      case 'undoApproval':
        void finish(undoEmployeeExpenseApproval(first.id));
        break;
      case 'undoPaid':
        void finish(markEmployeeExpensesPaid({ ids: possible.map(({ id }) => id), paidAt: null }));
        break;
      case 'correct':
        setFormOf({
          employeeId: first.employeeId,
          employeeName: first.employeeName,
          expense: first,
        });
        break;
      case 'sendBack':
      case 'markPaid':
      case 'sendToNetSuite':
      case 'setTaxCode':
        setAsking({ action, expenses: possible });
        break;
    }
  }

  const types = options?.employeeExpenseTypes ?? [];
  const employees = options?.expenseEmployees ?? [];
  const tripsOf = (employeeId: string): readonly FormTrip[] =>
    employees.find(({ id }) => id === employeeId)?.trips ?? [];
  const isSetUp = !options || types.length > 0;

  const settingsButton = (
    <Button variant="outline" asChild>
      <Link to={ROUTES.EXPENSES.SETTINGS}>
        <Settings className="size-4" />
        {t('Settings')}
      </Link>
    </Button>
  );

  return (
    <PageLayout
      title={t('Employee expenses')}
      description={t(
        'What employees paid for the business: check it against the receipt, approve it into the books, and pay it back.',
      )}
      headerActions={
        isSetUp ? (
          <div className="flex flex-wrap gap-2">
            {settingsButton}
            <Button onClick={() => setChoosingEmployee(true)} disabled={!options}>
              <Plus className="size-4" />
              {t('Add an expense')}
            </Button>
          </div>
        ) : undefined
      }
    >
      <LoadErrorAlert error={optionsError ?? error} title={t('Could not load the expenses')} />
      {isSetUp ? (
        <>
          <ExpensesFilterBar
            filters={filters}
            employees={employees}
            onChange={changes => {
              // it may not be in the list any more, and would open by itself once it is again
              setOpenId(null);
              setSearchParams(
                previous => {
                  const next = new URLSearchParams(previous);
                  for (const [name, value] of Object.entries(changes)) {
                    if (value === null) {
                      next.delete(name);
                    } else {
                      next.set(name, value);
                    }
                  }
                  return next;
                },
                { replace: true },
              );
            }}
          />

          {fetching && !data ? (
            <div className="flex justify-center">
              <AccounterBarSpinner />
            </div>
          ) : (
            <div className="rounded-md border" aria-busy={fetching}>
              <Table>
                <TableHeader>
                  {table.getHeaderGroups().map(headerGroup => (
                    <TableRow key={headerGroup.id}>
                      {headerGroup.headers.map(header => (
                        <TableHead key={header.id}>
                          {header.isPlaceholder
                            ? null
                            : flexRender(header.column.columnDef.header, header.getContext())}
                        </TableHead>
                      ))}
                    </TableRow>
                  ))}
                </TableHeader>
                <TableBody>
                  {rows.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={columns.length}
                        className="py-8 text-center text-gray-500"
                      >
                        {filters.tab === 'waiting'
                          ? t('Nothing waits for approval')
                          : t('No expenses match the filters')}
                      </TableCell>
                    </TableRow>
                  ) : (
                    table.getRowModel().rows.map(row => (
                      <TableRow
                        key={row.id}
                        className="cursor-pointer"
                        data-testid="expense-row"
                        data-state={row.getIsSelected() ? 'selected' : undefined}
                        onClick={() => setOpenId(row.id)}
                      >
                        {row.getVisibleCells().map(cell => (
                          <TableCell key={cell.id}>
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          )}
          {selected.length > 0 ? (
            <SelectionBar
              selected={selected}
              caller={caller}
              busy={busy}
              onAction={action => act(action, selected)}
              onClear={() => setRowSelection({})}
            />
          ) : (
            rows.length > 0 && (
              <p className="text-sm text-hc-fg-2">
                <bdi>{summaryOf(rows)}</bdi>
              </p>
            )
          )}
        </>
      ) : (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ReceiptText />
            </EmptyMedia>
            <EmptyTitle>{t('Let employees send in what they paid')}</EmptyTitle>
            <EmptyDescription>
              {t(
                'They photograph a receipt on their phone, you approve it here, and it is in the books.',
              )}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild>
              <Link to={ROUTES.EXPENSES.SETTINGS}>{t('Set up employee expenses')}</Link>
            </Button>
          </EmptyContent>
        </Empty>
      )}

      {open && !formOf && (
        <ExpenseDetails
          expense={open}
          isOwner={isOwner}
          netSuite={netSuite}
          busy={busy}
          onAction={action => act(action, [open])}
          onClose={() => setOpenId(null)}
          onPrevious={openIndex > 0 ? () => setOpenId(rows[openIndex - 1].id) : undefined}
          onNext={openIndex < rows.length - 1 ? () => setOpenId(rows[openIndex + 1].id) : undefined}
        />
      )}
      {formOf && (
        <ExpenseFormPanel
          expense={formOf.expense}
          employeeName={formOf.employeeName}
          types={types.filter(({ id, isActive }) => isActive || id === formOf.expense?.type.id)}
          trips={tripsOf(formOf.employeeId)}
          saving={saving}
          receiptOptional
          submitLabel={t('Save')}
          onSave={async ({ input, receipt }) => {
            const saved = await saveEmployeeExpense({
              employeeId: formOf.employeeId,
              input,
              receipt,
            });
            if (saved) {
              void refresh();
              void refreshOptions();
            }
            return saved;
          }}
          onClose={() => setFormOf(null)}
        />
      )}
      {choosingEmployee && (
        <ChooseEmployeeDialog
          employees={employees}
          onClose={() => setChoosingEmployee(false)}
          onChosen={employeeId => {
            setChoosingEmployee(false);
            const employee = employees.find(({ id }) => id === employeeId);
            if (employee) {
              setFormOf({ employeeId, employeeName: employee.name, expense: null });
            }
          }}
        />
      )}
      {asking?.action === 'sendBack' && (
        <SendBackDialog
          employeeName={asking.expenses[0].employeeName}
          sending={sendingBack}
          onClose={() => setAsking(null)}
          onSend={reason =>
            void finish(rejectEmployeeExpense({ id: asking.expenses[0].id, reason }), {
              decided: true,
            })
          }
        />
      )}
      {asking?.action === 'markPaid' && (
        <MarkPaidDialog
          summary={summaryOf(asking.expenses)}
          busy={markingPaid}
          onClose={() => setAsking(null)}
          onSubmit={(paidAt: TimelessDateString) =>
            void finish(
              markEmployeeExpensesPaid({ ids: asking.expenses.map(({ id }) => id), paidAt }),
            )
          }
        />
      )}
      {asking?.action === 'sendToNetSuite' && (
        <SendToNetSuiteDialog
          summary={summaryOf(asking.expenses)}
          asJournal={netSuiteSettings?.expenseTarget === NetSuiteExpenseTarget.JournalEntry}
          settingsMissing={(netSuiteSettings?.missing.length ?? 0) > 0}
          busy={sending}
          onClose={() => setAsking(null)}
          onSubmit={date =>
            void finish(
              sendExpensesToNetSuite({ expenseIds: asking.expenses.map(({ id }) => id), date }),
            )
          }
        />
      )}
      {asking?.action === 'setTaxCode' && (
        <TaxCodeDialog
          summary={summaryOf(asking.expenses)}
          taxCodes={netSuiteSettings?.taxCodes ?? []}
          subsidiaryId={netSuiteSettings?.subsidiaryId ?? null}
          current={
            asking.expenses.length === 1 ? (asking.expenses[0].netSuiteTaxCodeId ?? null) : null
          }
          busy={savingTaxCode}
          onClose={() => setAsking(null)}
          onSubmit={taxCodeId =>
            void finish(
              setExpenseTaxCode({ expenseIds: asking.expenses.map(({ id }) => id), taxCodeId }),
            )
          }
        />
      )}
    </PageLayout>
  );
}

const BATCH_ACTIONS: ReadonlyArray<{
  action: ExpenseAction;
  label: (count: number) => string;
}> = [
  { action: 'approve', label: count => t('Approve ({count})', { count }) },
  { action: 'sendToNetSuite', label: count => t('Send to NetSuite ({count})', { count }) },
  { action: 'markPaid', label: count => t('Mark as paid back ({count})', { count }) },
  { action: 'setTaxCode', label: count => t('Tax code ({count})', { count }) },
];

/**
 * What can be done with the selected expenses, and with how many of them. It stays at the foot of
 * the screen: above the table it would push the rows away from under the pointer.
 */
function SelectionBar({
  selected,
  caller,
  busy,
  onAction,
  onClear,
}: {
  selected: readonly ExpenseRow[];
  caller: { isOwner: boolean; netSuite: boolean };
  busy: boolean;
  onAction: (action: ExpenseAction) => void;
  onClear: () => void;
}): ReactElement {
  return (
    <div
      className="sticky bottom-4 z-10 flex flex-wrap items-center gap-3 rounded-lg border bg-hc-surface px-4 py-3 text-sm shadow-lg"
      role="toolbar"
      aria-label={t('Selected expenses')}
    >
      <bdi className="font-medium">{summaryOf(selected)}</bdi>
      {BATCH_ACTIONS.map(({ action, label }) => {
        const count = selected.filter(expense => canDo(action, expense, caller)).length;
        return count > 0 ? (
          <Button
            key={action}
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => onAction(action)}
          >
            {label(count)}
          </Button>
        ) : null;
      })}
      <Button size="sm" variant="ghost" className="ms-auto" onClick={onClear}>
        {t('Clear the selection')}
      </Button>
    </div>
  );
}

/** What employees paid for the business, for its owner and its bookkeeper. */
export function Expenses(): ReactElement {
  return (
    <RelayProvider>
      <ExpensesScreen />
    </RelayProvider>
  );
}
