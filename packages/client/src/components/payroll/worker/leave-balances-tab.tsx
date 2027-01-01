import { useState, type FormEvent, type ReactElement } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { graphql } from 'react-relay';
import {
  formatMonth,
  formatNumber,
  isPayrollMonth,
  parseOptionalNumber,
} from '../../../helpers/payroll.js';
import {
  useDeleteEmployeeLeaveBalance,
  useSetEmployeeLeaveBalance,
} from '../../../hooks/use-employee-leave-balances.js';
import { t } from '../../../i18n/index.js';
import type { LeaveBalancesTabQuery } from '../../../relay/__generated__/LeaveBalancesTabQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Button } from '../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { Textarea } from '../../ui/textarea.js';
import { PayrollErrorAlert } from '../payroll-error.js';
import { PayrollMonthInput } from '../period-pickers.js';

const leaveBalancesQuery = graphql`
  query LeaveBalancesTabQuery($employeeId: UUID!) {
    employeeLeaveBalances(employeeId: $employeeId) {
      id
      asOfMonth
      vacationDays
      sicknessDays
      note
    }
  }
`;

type Entry = {
  asOfMonth: string;
  vacationDays?: number | null;
  sicknessDays?: number | null;
  note?: string | null;
};

type Props = {
  workerId: string;
  startDate: string | null | undefined;
  canEdit: boolean;
};

/**
 * Opening (and corrected) vacation and sick day balances. Payroll and the vacation reserve walk the
 * balance forward from the latest of these, or of a payslip, so an employee whose salary history
 * does not reach back to the start of work needs one.
 */
export function LeaveBalancesTab({ workerId, startDate, canEdit }: Props): ReactElement {
  const [editing, setEditing] = useState<Entry | null>(null);
  const [{ data, fetching, error }, reload] = useSectionQuery<LeaveBalancesTabQuery>(
    leaveBalancesQuery,
    { employeeId: workerId },
    { quiet: true },
  );
  const { fetching: deleting, execute: remove } = useDeleteEmployeeLeaveBalance();
  const entries = (data?.employeeLeaveBalances ?? []).toSorted((a, b) =>
    b.asOfMonth.localeCompare(a.asOfMonth),
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-gray-600">
          {startDate
            ? t(
                "Balances at the end of a month, in full working days: for example the opening balance from the previous payroll provider's last payslip. Needed when salary records start after the start of work ({startDate}).",
                { startDate },
              )
            : t(
                "Balances at the end of a month, in full working days: for example the opening balance from the previous payroll provider's last payslip. Needed when salary records start after the start of work.",
              )}
        </p>
        {canEdit && (
          <Button onClick={() => setEditing({ asOfMonth: '' })}>
            <Plus className="size-4" />
            {t('Add a balance')}
          </Button>
        )}
      </div>
      <PayrollErrorAlert error={error} subject={t('the leave balances')} />
      {fetching && !data ? (
        <AccounterBarSpinner />
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('End of month')}</TableHead>
                <TableHead className="text-end rtl:text-start">{t('Vacation days')}</TableHead>
                <TableHead className="text-end rtl:text-start">{t('Sick days')}</TableHead>
                <TableHead>{t('Note')}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-6 text-center text-gray-500">
                    {t('No balances entered')}
                  </TableCell>
                </TableRow>
              ) : (
                entries.map(entry => (
                  <TableRow key={entry.id} data-testid="leave-balance-row">
                    <TableCell>{formatMonth(entry.asOfMonth)}</TableCell>
                    <TableCell className="text-end rtl:text-start tabular-nums">
                      {entry.vacationDays == null ? '—' : formatNumber(entry.vacationDays)}
                    </TableCell>
                    <TableCell className="text-end rtl:text-start tabular-nums">
                      {entry.sicknessDays == null ? '—' : formatNumber(entry.sicknessDays)}
                    </TableCell>
                    <TableCell className="max-w-64 text-sm text-gray-600">
                      {entry.note ?? ''}
                    </TableCell>
                    <TableCell>
                      {canEdit && (
                        <div className="flex justify-end gap-1">
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={t('Edit {name}', { name: formatMonth(entry.asOfMonth) })}
                            onClick={() => setEditing(entry)}
                          >
                            <Pencil className="size-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            disabled={deleting}
                            aria-label={t('Remove {name}', { name: formatMonth(entry.asOfMonth) })}
                            onClick={async () => {
                              if (
                                await remove({ employeeId: workerId, asOfMonth: entry.asOfMonth })
                              ) {
                                reload();
                              }
                            }}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      )}
      {editing && (
        <LeaveBalanceDialog
          workerId={workerId}
          current={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

function LeaveBalanceDialog({
  workerId,
  current,
  onClose,
  onSaved,
}: {
  workerId: string;
  current: Entry;
  onClose: () => void;
  onSaved: () => void;
}): ReactElement {
  const [form, setForm] = useState(() => ({
    asOfMonth: current.asOfMonth,
    vacationDays: current.vacationDays == null ? '' : String(current.vacationDays),
    sicknessDays: current.sicknessDays == null ? '' : String(current.sicknessDays),
    note: current.note ?? '',
  }));
  const { fetching, execute } = useSetEmployeeLeaveBalance();
  const vacationDays = parseOptionalNumber(form.vacationDays);
  const sicknessDays = parseOptionalNumber(form.sicknessDays);
  const valid = isPayrollMonth(form.asOfMonth) && (vacationDays != null || sicknessDays != null);

  const onSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!valid) {
      return;
    }
    const saved = await execute({
      input: {
        employeeId: workerId,
        asOfMonth: form.asOfMonth,
        vacationDays,
        sicknessDays,
        note: form.note.trim() || null,
      },
    });
    if (saved) {
      onSaved();
    }
  };

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t('Leave balance')}</DialogTitle>
            <DialogDescription>
              {t(
                "The balances at the end of the month, after its accrual and use. Replaces an entry of the same month. An entry in a closed year changes that year's vacation reserve when its ledger is regenerated.",
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="leave-month">{t('End of month')}</Label>
              <PayrollMonthInput
                id="leave-month"
                className="w-full"
                month={isPayrollMonth(form.asOfMonth) ? form.asOfMonth : null}
                disabled={!!current.asOfMonth}
                onChange={asOfMonth => setForm({ ...form, asOfMonth })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="leave-vacation">{t('Vacation days')}</Label>
              <Input
                id="leave-vacation"
                type="number"
                step="0.01"
                value={form.vacationDays}
                onChange={event => setForm({ ...form, vacationDays: event.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="leave-sick">{t('Sick days')}</Label>
              <Input
                id="leave-sick"
                type="number"
                step="0.01"
                value={form.sicknessDays}
                onChange={event => setForm({ ...form, sicknessDays: event.target.value })}
              />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="leave-note">{t('Note')}</Label>
            <Textarea
              id="leave-note"
              placeholder={t('Where the figure came from')}
              value={form.note}
              onChange={event => setForm({ ...form, note: event.target.value })}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={fetching || !valid}>
              {t('Save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
