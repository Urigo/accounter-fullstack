import { useState, type FormEvent, type ReactElement } from 'react';
import { Check, Pencil, Plus } from 'lucide-react';
import { PayrollMonthInputsStatus } from '../../../gql/graphql.js';
import {
  defaultPayrollMonth,
  formatIls,
  formatMonth,
  formatNumber,
  isPayrollMonth,
  parseOptionalNumber,
} from '../../../helpers/payroll.js';
import {
  useApproveMonthInputs,
  useSetPayrollMonthInputs,
} from '../../../hooks/use-payroll-run-mutations.js';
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
import { InputsStatusBadge } from '../status-badges.js';
import { Cell, ListEditor } from './list-editor.js';
import type { MonthInputs } from './types.js';

type Props = {
  workerId: string;
  inputs: MonthInputs[];
  canEdit: boolean;
  onChange: () => void;
};

/** Days and one-off items per month: what the employee submitted and the owner approved. */
export function MonthInputsTab({ workerId, inputs, canEdit, onChange }: Props): ReactElement {
  const [editing, setEditing] = useState<{ month: string; current?: MonthInputs } | null>(null);
  const { fetching: approving, execute: approve } = useApproveMonthInputs();
  const sorted = [...inputs].sort((a, b) => b.month.localeCompare(a.month));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-gray-600">
          Employees submit their vacation, sick and reserve-duty days; they count once approved.
        </p>
        {canEdit && (
          <Button onClick={() => setEditing({ month: defaultPayrollMonth() })}>
            <Plus className="size-4" />
            Enter a month
          </Button>
        )}
      </div>
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Month</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Work days</TableHead>
              <TableHead className="text-right">Vacation</TableHead>
              <TableHead className="text-right">Sick</TableHead>
              <TableHead className="text-right">Reserve duty</TableHead>
              <TableHead>One-off items</TableHead>
              <TableHead>Notes</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="py-6 text-center text-gray-500">
                  No month inputs yet
                </TableCell>
              </TableRow>
            ) : (
              sorted.map(input => (
                <TableRow key={input.id} data-testid="month-inputs-row">
                  <TableCell>{formatMonth(input.month)}</TableCell>
                  <TableCell>
                    <InputsStatusBadge status={input.status} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatNumber(input.workDays)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatNumber(input.vacationDays)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatNumber(input.sickDays)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatNumber(input.reserveDays)}
                    {input.reserveDutyPay ? (
                      <span className="block text-xs text-gray-500">
                        BL pay {formatIls(input.reserveDutyPay, 0)}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-sm">
                    {input.payItems.length === 0
                      ? '—'
                      : input.payItems
                          .map(item => `${item.label || item.code} ${formatIls(item.amount, 0)}`)
                          .join(', ')}
                  </TableCell>
                  <TableCell className="max-w-64 text-sm text-gray-600">
                    {input.employeeNote && <div>Employee: {input.employeeNote}</div>}
                    {input.ownerNote && <div>Owner: {input.ownerNote}</div>}
                  </TableCell>
                  <TableCell>
                    {canEdit && (
                      <div className="flex justify-end gap-1">
                        {input.status === PayrollMonthInputsStatus.Submitted && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={approving}
                            onClick={async () => {
                              if (await approve({ month: input.month, workerIds: [workerId] })) {
                                onChange();
                              }
                            }}
                          >
                            <Check className="size-4" />
                            Approve
                          </Button>
                        )}
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Edit ${formatMonth(input.month)}`}
                          onClick={() => setEditing({ month: input.month, current: input })}
                        >
                          <Pencil className="size-4" />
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
      {editing && (
        <MonthInputsDialog
          workerId={workerId}
          month={editing.month}
          current={editing.current ?? sorted.find(input => input.month === editing.month)}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onChange();
          }}
        />
      )}
    </div>
  );
}

type Item = { code: string; label: string; amount: string };

function MonthInputsDialog({
  workerId,
  month: initialMonth,
  current,
  onClose,
  onSaved,
}: {
  workerId: string;
  month: string;
  current: MonthInputs | undefined;
  onClose: () => void;
  onSaved: () => void;
}): ReactElement {
  const [month, setMonth] = useState(initialMonth);
  const [form, setForm] = useState(() => ({
    workDays: current?.workDays == null ? '' : String(current.workDays),
    vacationDays: String(current?.vacationDays ?? 0),
    sickDays: String(current?.sickDays ?? 0),
    reserveDays: String(current?.reserveDays ?? 0),
    reserveDutyPay: current?.reserveDutyPay == null ? '' : String(current.reserveDutyPay),
    otherEmployerSalary:
      current?.otherEmployerSalary == null ? '' : String(current.otherEmployerSalary),
    otherEmployerTax: current?.otherEmployerTax == null ? '' : String(current.otherEmployerTax),
    ownerNote: current?.ownerNote ?? '',
    payItems: (current?.payItems.map(item => ({
      code: item.code,
      label: item.label ?? '',
      amount: String(item.amount),
    })) ?? []) as Item[],
  }));
  const { fetching, execute } = useSetPayrollMonthInputs();
  type Form = typeof form;
  const set = <K extends keyof Form>(key: K, value: Form[K]): void =>
    setForm(previous => ({ ...previous, [key]: value }));

  const onSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!isPayrollMonth(month)) {
      return;
    }
    const saved = await execute({
      workerId,
      month,
      input: {
        workDays: parseOptionalNumber(form.workDays),
        vacationDays: parseOptionalNumber(form.vacationDays) ?? 0,
        sickDays: parseOptionalNumber(form.sickDays) ?? 0,
        reserveDays: parseOptionalNumber(form.reserveDays) ?? 0,
        reserveDutyPay: parseOptionalNumber(form.reserveDutyPay),
        otherEmployerSalary: parseOptionalNumber(form.otherEmployerSalary),
        otherEmployerTax: parseOptionalNumber(form.otherEmployerTax),
        ownerNote: form.ownerNote.trim() || null,
        payItems: form.payItems
          .filter(item => item.code && parseOptionalNumber(item.amount) != null)
          .map(item => ({
            code: item.code,
            label: item.label || null,
            amount: parseOptionalNumber(item.amount) ?? 0,
          })),
      },
    });
    if (saved) {
      onSaved();
    }
  };

  const numberInput = (key: keyof Form, label: string): ReactElement => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`inputs-${key}`}>{label}</Label>
      <Input
        id={`inputs-${key}`}
        type="number"
        step="0.5"
        value={form[key] as string}
        onChange={event => set(key, event.target.value as never)}
      />
    </div>
  );

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Month inputs</DialogTitle>
            <DialogDescription>
              Saved as approved. Replaces what was entered or submitted for the month.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="inputs-month">Month</Label>
              <Input
                id="inputs-month"
                type="month"
                value={month}
                onChange={event => setMonth(event.target.value)}
                required
              />
            </div>
            {numberInput('workDays', 'Work days')}
            {numberInput('vacationDays', 'Vacation days')}
            {numberInput('sickDays', 'Sick days')}
            {numberInput('reserveDays', 'Reserve-duty days')}
            {numberInput('reserveDutyPay', 'Reserve pay from BL (₪)')}
            {numberInput('otherEmployerSalary', 'Other employer salary (₪)')}
            {numberInput('otherEmployerTax', 'Other employer tax (₪)')}
          </div>
          <ListEditor
            label="One-off pay items (bonus, differences)"
            items={form.payItems}
            onChange={items => set('payItems', items)}
            create={() => ({ code: 'BONUS', label: '', amount: '' })}
            renderItem={(item, update) => (
              <>
                <Cell label="Code">
                  <Input
                    className="w-32"
                    value={item.code}
                    onChange={event => update({ code: event.target.value.toUpperCase() })}
                  />
                </Cell>
                <Cell label="Label">
                  <Input
                    value={item.label}
                    onChange={event => update({ label: event.target.value })}
                  />
                </Cell>
                <Cell label="Amount (₪)">
                  <Input
                    type="number"
                    step="0.01"
                    className="w-32"
                    value={item.amount}
                    onChange={event => update({ amount: event.target.value })}
                  />
                </Cell>
              </>
            )}
          />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="inputs-note">Note</Label>
            <Textarea
              id="inputs-note"
              value={form.ownerNote}
              onChange={event => set('ownerNote', event.target.value)}
            />
          </div>
          {current?.employeeNote && (
            <p className="text-sm text-gray-600">Employee’s note: {current.employeeNote}</p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={fetching || !isPayrollMonth(month)}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
