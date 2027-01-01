import { useState, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { Link } from 'react-router';
import { ChargeType, PayrollRunStatus } from '../../../gql/schema-types.js';
import {
  addMonths,
  defaultPayrollMonth,
  formatIls,
  formatMonth,
  isPayrollMonth,
  splitMonth,
  toTimelessDate,
  type PayrollMonth,
} from '../../../helpers/payroll.js';
import { useFinalizePayrollRun } from '../../../hooks/use-payroll-run-mutations.js';
import { ltr, t } from '../../../i18n/index.js';
import { cn } from '../../../lib/utils.js';
import type { FinalizeDialogChargesQuery } from '../../../relay/__generated__/FinalizeDialogChargesQuery.graphql.js';
import type { FinalizeDialogRunQuery } from '../../../relay/__generated__/FinalizeDialogRunQuery.graphql.js';
import { useFormQuery } from '../../../relay/form-query.js';
import { ROUTES } from '../../../router/routes.js';
import { Alert, AlertDescription } from '../../ui/alert.js';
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
import { MonthStepper } from '../period-pickers.js';
import { RunStatusBadge } from '../status-badges.js';
import { FinalizeWarning } from './finalize-warning.js';

const chargesQuery = graphql`
  query FinalizeDialogChargesQuery($filters: ChargeFilter!) {
    allCharges(filters: $filters, limit: 50) {
      nodes {
        id
        userDescription
        minEventDate
        totalAmount {
          formatted
        }
      }
    }
  }
`;

const runQuery = graphql`
  query FinalizeDialogRunQuery($month: String!) {
    payrollRun(month: $month) {
      status
      totals {
        workerCount
        net
      }
    }
  }
`;

/** The last day of a month, as a date string. */
function lastDay(month: PayrollMonth): string {
  const [year, monthNumber] = splitMonth(month);
  const day = new Date(year, monthNumber, 0).getDate();
  return `${month}-${String(day).padStart(2, '0')}`;
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** finalize this month: the dialog asks for the salary charge */
  month?: PayrollMonth;
  /** fill this salary charge: the dialog asks for the month */
  chargeId?: string;
  onFinalized?: () => void;
};

/**
 * Finalizes an approved run into a salary charge: the run is stored as history and its numbers
 * become the charge's salary records. Opened from the payroll screen (the month is known) or from
 * a salary charge (the charge is known).
 */
export function FinalizeRunDialog({
  open,
  onOpenChange,
  month: fixedMonth,
  chargeId: fixedChargeId,
  onFinalized,
}: Props): ReactElement {
  const [month, setMonth] = useState<PayrollMonth>(fixedMonth ?? defaultPayrollMonth());
  const [chargeId, setChargeId] = useState<string>(fixedChargeId ?? '');
  const { fetching, execute } = useFinalizePayrollRun();

  const { data: runData, fetching: runFetching } = useFormQuery<FinalizeDialogRunQuery>(
    runQuery,
    { month },
    { pause: !open || !isPayrollMonth(month) },
  );
  // A salary charge is dated by its payments, usually early in the following month.
  const { data: chargesData, fetching: chargesFetching } = useFormQuery<FinalizeDialogChargesQuery>(
    chargesQuery,
    {
      filters: {
        byChargeTypes: [ChargeType.Payroll],
        fromAnyDate: toTimelessDate(`${month}-01`),
        toAnyDate: toTimelessDate(lastDay(addMonths(month, 1))),
      },
    },
    { pause: !open || !!fixedChargeId || !isPayrollMonth(month) },
  );

  const run = runData?.payrollRun;
  const approved = run?.status === PayrollRunStatus.Approved;
  const charges = chargesData?.allCharges.nodes ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl" onClick={event => event.stopPropagation()}>
        <DialogHeader>
          <DialogTitle>{t('Fill the salary charge from the payroll run')}</DialogTitle>
          <DialogDescription>
            {t(
              'Finalizing stores the run as history and writes its numbers as the salary records of the charge. The month can no longer change afterwards.',
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label>{t('Payroll month')}</Label>
            {fixedMonth ? (
              <span className="font-medium">{formatMonth(fixedMonth)}</span>
            ) : (
              <MonthStepper month={month} onChange={setMonth} />
            )}
            <div className="flex items-center gap-2 text-sm">
              {runFetching ? (
                <span className="text-gray-500">{t('Checking the run…')}</span>
              ) : run ? (
                <>
                  <RunStatusBadge status={run.status} />
                  <span className="text-gray-600">
                    {t('{count} employees, net {net}', {
                      count: run.totals.workerCount,
                      net: ltr(formatIls(run.totals.net)),
                    })}
                  </span>
                  <Link className="text-blue-700 hover:underline" to={ROUTES.PAYROLL.MONTH(month)}>
                    {t('Review')}
                  </Link>
                </>
              ) : (
                <span className="text-gray-500">
                  {t('No run for {month}.', { month: formatMonth(month) })}{' '}
                  <Link className="text-blue-700 hover:underline" to={ROUTES.PAYROLL.MONTH(month)}>
                    {t('Open the month')}
                  </Link>
                </span>
              )}
            </div>
          </div>

          {run && !approved && run.status !== PayrollRunStatus.Finalized && (
            <Alert className="border-amber-300 bg-amber-50">
              <AlertDescription>
                {t(
                  'The run must be approved (by the owner or the accountant) before it is finalized.',
                )}
              </AlertDescription>
            </Alert>
          )}
          {run?.status === PayrollRunStatus.Finalized && (
            <Alert>
              <AlertDescription>{t('This month is already finalized.')}</AlertDescription>
            </Alert>
          )}
          {/* The payroll page says this itself, in full, behind the dialog it opens. */}
          {approved && fixedChargeId && <FinalizeWarning month={month} />}

          {!fixedChargeId && (
            <div className="flex flex-col gap-1.5">
              <Label>{t('Salary charge')}</Label>
              {chargesFetching ? (
                <span className="text-sm text-gray-500">{t('Looking for salary charges…')}</span>
              ) : charges.length === 0 ? (
                <span className="text-sm text-gray-500">
                  {t('No salary charge dated {month} or the month after. Paste its id below.', {
                    month: formatMonth(month),
                  })}
                </span>
              ) : (
                <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto" role="listbox">
                  {charges.map(charge => (
                    <li key={charge.id}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={chargeId === charge.id}
                        onClick={() => setChargeId(charge.id)}
                        className={cn(
                          'flex w-full justify-between rounded-md border px-3 py-2 text-start text-sm hover:bg-gray-50',
                          chargeId === charge.id && 'border-gray-900 bg-gray-50',
                        )}
                      >
                        <span>
                          {charge.userDescription || t('Salary charge')}
                          <span className="ms-2 text-xs text-gray-500">{charge.minEventDate}</span>
                        </span>
                        <span className="tabular-nums">
                          <bdi dir="ltr">{charge.totalAmount?.formatted}</bdi>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <Input
                aria-label={t('Salary charge id')}
                placeholder={t('Charge id')}
                className="font-mono text-xs"
                value={chargeId}
                onChange={event => setChargeId(event.target.value.trim())}
              />
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('Cancel')}
          </Button>
          <Button
            disabled={!approved || !chargeId || fetching}
            onClick={async () => {
              if (await execute({ month, chargeId })) {
                onOpenChange(false);
                onFinalized?.();
              }
            }}
          >
            {t('Finalize {month}', { month: formatMonth(month) })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
