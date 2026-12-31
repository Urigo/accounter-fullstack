import type { ReactElement } from 'react';
import { NetSuitePayableProblem } from '../../../gql/schema-types.js';
import { formatTimelessDate, type TimelessDateString } from '../../../helpers/dates.js';
import { ltr, t } from '../../../i18n/index.js';
import { cn } from '../../../lib/utils.js';
import { NumberInput } from '../../common/inputs/number-input.js';
import { Badge } from '../../ui/badge.js';
import { Checkbox } from '../../ui/checkbox.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { formatNetSuiteAmount } from '../amounts.js';
import { NetSuiteLink } from '../netsuite-parts.js';
import {
  editProblem,
  isPaidBack,
  isPayable,
  PAYABLE_TYPE_LABELS,
  problemText,
  toPay,
  withholdingSource,
  type Payable,
  type PayableEdit,
} from './payment-model.js';

/** What the business owes, to choose what is paid now and how much of it. */
export function PayablesTable({
  payables,
  chosen,
  edits,
  today,
  payOn,
  onChoose,
  onEdit,
}: {
  payables: readonly Payable[];
  chosen: ReadonlySet<string>;
  edits: ReadonlyMap<string, PayableEdit>;
  today: TimelessDateString;
  payOn: TimelessDateString;
  onChoose: (ids: readonly string[], isChosen: boolean) => void;
  onEdit: (id: string, edit: PayableEdit) => void;
}): ReactElement {
  // the money of those that were paid back is not sent again by choosing everything
  const free = payables.filter(payable => isPayable(payable) && !isPaidBack(payable));
  const isAll = free.length > 0 && free.every(({ id }) => chosen.has(id));

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-10">
            <Checkbox
              checked={isAll}
              disabled={free.length === 0}
              onCheckedChange={value =>
                onChoose(
                  free.map(({ id }) => id),
                  value === true,
                )
              }
              aria-label={t('Choose all')}
            />
          </TableHead>
          <TableHead>{t('Due')}</TableHead>
          <TableHead>{t('Payee')}</TableHead>
          <TableHead>{t('For')}</TableHead>
          <TableHead>{t('Bank account')}</TableHead>
          <TableHead className="text-end rtl:text-start">{t('Still open')}</TableHead>
          <TableHead className="text-end rtl:text-start">{t('Pay off')}</TableHead>
          <TableHead className="text-end rtl:text-start">{t('Withheld, %')}</TableHead>
          <TableHead className="text-end rtl:text-start">{t('Transfer')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {payables.map(payable => (
          <PayableRow
            key={payable.id}
            payable={payable}
            isChosen={chosen.has(payable.id)}
            edit={edits.get(payable.id)}
            today={today}
            payOn={payOn}
            onChoose={isChosen => onChoose([payable.id], isChosen)}
            onEdit={edit => onEdit(payable.id, edit)}
          />
        ))}
      </TableBody>
    </Table>
  );
}

function PayableRow({
  payable,
  isChosen,
  edit,
  today,
  payOn,
  onChoose,
  onEdit,
}: {
  payable: Payable;
  isChosen: boolean;
  edit: PayableEdit | undefined;
  today: TimelessDateString;
  payOn: TimelessDateString;
  onChoose: (isChosen: boolean) => void;
  onEdit: (edit: PayableEdit) => void;
}): ReactElement {
  const dueDate = payable.dueDate ?? payable.date;
  const { gross, rate, withheld, amount } = toPay(payable, edit);
  const problem = editProblem(payable, edit);
  const canBeChosen = isPayable(payable);
  const source = withholdingSource(payable.withholding, payOn);
  // the page says once, above the table, that certificates cannot be seen
  const problems = payable.problems.filter(
    item => item !== NetSuitePayableProblem.CertificateUnreadable,
  );

  return (
    <TableRow data-state={isChosen ? 'selected' : undefined}>
      <TableCell>
        <Checkbox
          checked={isChosen}
          disabled={!canBeChosen}
          onCheckedChange={value => onChoose(value === true)}
          aria-label={t('Pay {name}, {number}', {
            name: payable.entityName,
            number: payable.number ?? payable.id,
          })}
        />
      </TableCell>
      <TableCell className={cn(dueDate < today && 'text-red-800')}>
        <bdi>{formatTimelessDate(dueDate as TimelessDateString)}</bdi>
      </TableCell>
      <TableCell className="max-w-60">
        <p className="truncate font-medium rtl:text-right" dir="auto">
          {payable.entityName}
        </p>
        {payable.legalName && payable.legalName !== payable.entityName && (
          <p className="truncate text-xs text-hc-fg-2 rtl:text-right" dir="auto">
            {payable.legalName}
          </p>
        )}
        {payable.unusedCredit > 0 && (
          <p className="text-xs text-amber-900">
            {t('Unused credit: {amount}', {
              amount: ltr(formatNetSuiteAmount(payable.unusedCredit, payable.currency)),
            })}
          </p>
        )}
      </TableCell>
      <TableCell className="max-w-56">
        <p className="flex flex-wrap items-center gap-x-2">
          {PAYABLE_TYPE_LABELS[payable.type]}
          <NetSuiteLink url={payable.netSuiteUrl} label={payable.number} />
        </p>
        {payable.memo && (
          <p className="truncate text-xs text-hc-fg-2 rtl:text-right" dir="auto">
            {payable.memo}
          </p>
        )}
      </TableCell>
      <TableCell>
        {payable.bankAccount && <bdi>{payable.bankAccount}</bdi>}
        {problems.length > 0 && (
          <ul className="flex flex-wrap gap-1">
            {problems.map(item => (
              <li key={item}>
                <Badge
                  variant="outline"
                  className={cn(
                    'border-transparent whitespace-nowrap',
                    item === NetSuitePayableProblem.OtherMethod ||
                      item === NetSuitePayableProblem.InAnotherBatch
                      ? 'bg-gray-200 text-gray-800'
                      : 'bg-amber-100 text-amber-900',
                  )}
                >
                  {problemText(item, payable)}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </TableCell>
      <TableCell className="text-end rtl:text-start">
        <bdi dir="ltr">{formatNetSuiteAmount(payable.open, payable.currency)}</bdi>
        {payable.open !== payable.total && (
          <p className="text-xs text-hc-fg-2">
            {t('of {total}', {
              total: ltr(formatNetSuiteAmount(payable.total, payable.currency)),
            })}
          </p>
        )}
      </TableCell>
      <TableCell className="text-end rtl:text-start">
        {isChosen ? (
          <div className="ms-auto w-32">
            <NumberInput
              value={gross}
              onValueChange={value => onEdit({ ...edit, gross: value ?? 0 })}
              decimalScale={2}
              min={0}
              hideControls
              thousandSeparator=","
              dir="ltr"
              aria-invalid={problem?.field === 'gross'}
              aria-label={t('How much of what is owed to {name} to pay off', {
                name: payable.entityName,
              })}
            />
          </div>
        ) : (
          <bdi dir="ltr">{formatNetSuiteAmount(gross, payable.currency)}</bdi>
        )}
      </TableCell>
      <TableCell className="text-end rtl:text-start">
        {isChosen && !payable.isEmployee ? (
          <div className="ms-auto w-20">
            <NumberInput
              value={rate}
              onValueChange={value => onEdit({ ...edit, withholdingRate: value ?? 0 })}
              decimalScale={2}
              min={0}
              hideControls
              dir="ltr"
              aria-invalid={problem?.field === 'withholdingRate'}
              aria-label={t('Percent of tax withheld from {name}', { name: payable.entityName })}
            />
          </div>
        ) : (
          <bdi dir="ltr">{rate === 0 ? '–' : `${rate}%`}</bdi>
        )}
        {withheld > 0 && !problem && (
          <p className="text-xs text-hc-fg-2">
            <bdi dir="ltr">{formatNetSuiteAmount(withheld, payable.currency)}</bdi>
          </p>
        )}
        {source && (
          <p
            className={cn(
              'text-xs whitespace-nowrap',
              source.hasEnded ? 'text-amber-900' : 'text-hc-fg-2',
            )}
          >
            {source.text}
          </p>
        )}
      </TableCell>
      <TableCell className="text-end rtl:text-start font-medium">
        {problem ? (
          <span className="text-xs font-normal whitespace-normal text-red-800">{problem.text}</span>
        ) : (
          <bdi dir="ltr">{formatNetSuiteAmount(amount, payable.currency)}</bdi>
        )}
      </TableCell>
    </TableRow>
  );
}
