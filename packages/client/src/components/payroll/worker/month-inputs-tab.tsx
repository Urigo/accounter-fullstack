import { useState, type FormEvent, type ReactElement } from 'react';
import { Check, Pencil, Plus } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { PayrollMonthInputsStatus } from '../../../gql/schema-types.js';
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
import { ltr, numericDateLocale, t } from '../../../i18n/index.js';
import type {
  MonthInputsTab_worker$data,
  MonthInputsTab_worker$key,
} from '../../../relay/__generated__/MonthInputsTab_worker.graphql.js';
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
import { PayrollMonthInput } from '../period-pickers.js';
import { InputsStatusBadge } from '../status-badges.js';
import { Cell, ListEditor } from './list-editor.js';

const workerFragment = graphql`
  fragment MonthInputsTab_worker on Worker {
    id
    monthInputs(fromMonth: $inputsFrom) {
      id
      month
      status
      workDays
      vacationDays
      sickDays
      reserveDays
      payItems {
        code
        label
        amount
        pensionable
        taxable
      }
      otherEmployerSalary
      otherEmployerTax
      reserveDutyPay
      employeeNote
      ownerNote
      submittedAt
    }
  }
`;

type MonthInputs = MonthInputsTab_worker$data['monthInputs'][number];

type Props = {
  worker: MonthInputsTab_worker$key;
  canEdit: boolean;
  onChange: () => void;
};

/** Days and one-off items per month: what the employee submitted and the owner approved. */
export function MonthInputsTab({ worker, canEdit, onChange }: Props): ReactElement {
  const { id: workerId, monthInputs: inputs } = useFragment(workerFragment, worker);
  const [editing, setEditing] = useState<{ month: string; current?: MonthInputs } | null>(null);
  const { fetching: approving, execute: approve } = useApproveMonthInputs();
  const sorted = inputs.toSorted((a, b) => b.month.localeCompare(a.month));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-gray-600">
          {t(
            'Employees report their days off, or that they had none, for the owner to approve. The calculation counts them before that too.',
          )}
        </p>
        {canEdit && (
          <Button onClick={() => setEditing({ month: defaultPayrollMonth() })}>
            <Plus className="size-4" />
            {t('Enter a month')}
          </Button>
        )}
      </div>
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Month')}</TableHead>
              <TableHead>{t('Status')}</TableHead>
              <TableHead className="text-end rtl:text-start">{t('Work days')}</TableHead>
              <TableHead className="text-end rtl:text-start">{t('Vacation')}</TableHead>
              <TableHead className="text-end rtl:text-start">{t('Sick')}</TableHead>
              <TableHead className="text-end rtl:text-start">{t('Reserve duty')}</TableHead>
              <TableHead className="text-end rtl:text-start">{t('Other employer')}</TableHead>
              <TableHead>{t('One-off items')}</TableHead>
              <TableHead>{t('Notes')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.length === 0 ? (
              <TableRow>
                <TableCell colSpan={10} className="py-6 text-center text-gray-500">
                  {t('No month inputs yet')}
                </TableCell>
              </TableRow>
            ) : (
              sorted.map(input => (
                <TableRow key={input.id} data-testid="month-inputs-row">
                  <TableCell>{formatMonth(input.month)}</TableCell>
                  <TableCell>
                    <InputsStatusBadge status={input.status} />
                    {input.submittedAt && (
                      <span className="block text-xs text-gray-500">
                        {t('Reported {date}', {
                          date: new Date(input.submittedAt).toLocaleDateString(numericDateLocale),
                        })}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-end rtl:text-start tabular-nums">
                    {formatNumber(input.workDays)}
                  </TableCell>
                  <TableCell className="text-end rtl:text-start tabular-nums">
                    {formatNumber(input.vacationDays)}
                  </TableCell>
                  <TableCell className="text-end rtl:text-start tabular-nums">
                    {formatNumber(input.sickDays)}
                  </TableCell>
                  <TableCell className="text-end rtl:text-start tabular-nums">
                    {formatNumber(input.reserveDays)}
                    {input.reserveDutyPay ? (
                      <span className="block text-xs text-gray-500">
                        {t('BL pay {amount}', { amount: ltr(formatIls(input.reserveDutyPay, 0)) })}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-end rtl:text-start tabular-nums">
                    <bdi dir="ltr">{formatIls(input.otherEmployerSalary, 0)}</bdi>
                    {input.otherEmployerTax ? (
                      <span className="block text-xs text-gray-500">
                        {t('Tax {amount}', { amount: ltr(formatIls(input.otherEmployerTax, 0)) })}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-sm">
                    {input.payItems.length === 0
                      ? '—'
                      : input.payItems
                          .map(
                            item => `${item.label || item.code} ${ltr(formatIls(item.amount, 0))}`,
                          )
                          .join(', ')}
                  </TableCell>
                  <TableCell className="max-w-64 text-sm text-gray-600">
                    {input.employeeNote && (
                      <div>{t('Employee: {note}', { note: input.employeeNote })}</div>
                    )}
                    {input.ownerNote && <div>{t('Owner: {note}', { note: input.ownerNote })}</div>}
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
                            {t('Approve')}
                          </Button>
                        )}
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={t('Edit {month}', { month: formatMonth(input.month) })}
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

  // A label that wraps makes its cell taller: the inputs of a row stay level at the bottom.
  const numberInput = (key: keyof Form, label: string): ReactElement => (
    <div className="flex flex-col justify-end gap-1.5">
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
            <DialogTitle>{t('Month inputs')}</DialogTitle>
            <DialogDescription>
              {t('Saved as approved. Replaces what was entered or submitted for the month.')}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="flex flex-col justify-end gap-1.5">
              <Label htmlFor="inputs-month">{t('Month')}</Label>
              <PayrollMonthInput
                id="inputs-month"
                className="w-full"
                month={isPayrollMonth(month) ? month : null}
                onChange={setMonth}
              />
            </div>
            {numberInput('workDays', t('Work days'))}
            {numberInput('vacationDays', t('Vacation days'))}
            {numberInput('sickDays', t('Sick days'))}
            {numberInput('reserveDays', t('Reserve-duty days'))}
            {numberInput('reserveDutyPay', t('Reserve pay from BL (₪)'))}
            {numberInput('otherEmployerSalary', t('Other employer salary (₪)'))}
            {numberInput('otherEmployerTax', t('Other employer tax (₪)'))}
          </div>
          <ListEditor
            label={t('One-off pay items (bonus, differences)')}
            items={form.payItems}
            onChange={items => set('payItems', items)}
            create={() => ({ code: 'BONUS', label: '', amount: '' })}
            renderItem={(item, update) => (
              <>
                <Cell label={t('Code')}>
                  <Input
                    className="w-32"
                    value={item.code}
                    onChange={event => update({ code: event.target.value.toUpperCase() })}
                  />
                </Cell>
                <Cell label={t('Label')}>
                  <Input
                    value={item.label}
                    onChange={event => update({ label: event.target.value })}
                  />
                </Cell>
                <Cell label={t('Amount (₪)')}>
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
            <Label htmlFor="inputs-note">{t('Note')}</Label>
            <Textarea
              id="inputs-note"
              value={form.ownerNote}
              onChange={event => set('ownerNote', event.target.value)}
            />
          </div>
          {current?.employeeNote && (
            <p className="text-sm text-gray-600">
              {t('Employee’s note: {note}', { note: current.employeeNote })}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={fetching || !isPayrollMonth(month)}>
              {t('Save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
