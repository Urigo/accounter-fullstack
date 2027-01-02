import type { ReactElement, ReactNode } from 'react';
import { ChevronLeft, ChevronRight, FileText, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router';
import { EmployeeExpenseStatus } from '../../gql/schema-types.js';
import { FLIGHT_CLASS_LABELS } from '../../helpers/business-trips.js';
import { formatTimelessDate, type TimelessDateString } from '../../helpers/dates.js';
import { t } from '../../i18n/index.js';
import { ROUTES } from '../../router/routes.js';
import { FilePicture } from '../common/file-picture.js';
import { FormPanel } from '../common/form-panel/index.js';
import { NetSuiteState } from '../netsuite/netsuite-parts.js';
import { Alert, AlertDescription } from '../ui/alert.js';
import { Button } from '../ui/button.js';
import { canDo, type ExpenseAction } from './expense-actions.js';
import { ExpenseStatusBadge } from './expense-parts.js';
import type { ExpenseRow } from './expenses/columns.js';
import { formatDayOf } from './labels.js';

/** The buttons of the panel, in their order. What moves an expense on is the one to press first. */
const ACTIONS: ReadonlyArray<{ action: ExpenseAction; label: string; movesOn?: boolean }> = [
  { action: 'approve', label: t('Approve'), movesOn: true },
  { action: 'sendToNetSuite', label: t('Send to NetSuite'), movesOn: true },
  { action: 'markPaid', label: t('Mark as paid back'), movesOn: true },
  { action: 'sendBack', label: t('Send back') },
  { action: 'correct', label: t('Correct') },
  { action: 'undoApproval', label: t('Undo the approval') },
  { action: 'undoPaid', label: t('Undo paid back') },
];

function Fact({ label, children }: { label: string; children: ReactNode }): ReactElement | null {
  return children ? (
    <div className="min-w-0">
      <dt className="text-hc-fg-2">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  ) : null;
}

/** One expense next to its receipt, for whoever checks the one against the other. */
export function ExpenseDetails({
  expense,
  isOwner,
  netSuite,
  busy,
  onAction,
  onClose,
  onPrevious,
  onNext,
}: {
  expense: ExpenseRow;
  isOwner: boolean;
  netSuite: boolean;
  /** Whether an action is under way */
  busy: boolean;
  onAction: (action: ExpenseAction) => void;
  onClose: () => void;
  /** Opens the expense before it in the list; undefined at the first */
  onPrevious?: () => void;
  onNext?: () => void;
}): ReactElement {
  const actions = ACTIONS.filter(({ action }) => canDo(action, expense, { isOwner, netSuite }));
  const booking = expense.netSuiteBooking;
  const isSentBack = expense.status === EmployeeExpenseStatus.Rejected;

  return (
    <FormPanel
      onClose={onClose}
      size="lg"
      title={expense.type.name}
      description={
        <>
          <span>{expense.employeeName}</span>
          <ExpenseStatusBadge expense={expense} />
        </>
      }
      actions={
        <>
          <Button
            variant="ghost"
            size="icon"
            onClick={onPrevious}
            disabled={!onPrevious}
            aria-label={t('Previous expense')}
          >
            <ChevronLeft className="rtl:rotate-180" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={onNext}
            disabled={!onNext}
            aria-label={t('Next expense')}
          >
            <ChevronRight className="rtl:rotate-180" />
          </Button>
        </>
      }
    >
      <div className="grid min-h-0 flex-1 content-start gap-6 overflow-y-auto p-6 text-sm sm:grid-cols-2">
        <Receipt expense={expense} />
        <div className="flex flex-col gap-4">
          <p className="text-2xl font-semibold tabular-nums">
            <bdi dir="ltr">{expense.amount.formatted}</bdi>
          </p>
          {expense.possibleDuplicate && (
            <Alert className="border-amber-300 bg-amber-50">
              <TriangleAlert className="size-4" />
              <AlertDescription>
                {t(
                  'Maybe entered twice: another expense has the same receipt, or the same day and amount.',
                )}
              </AlertDescription>
            </Alert>
          )}
          {expense.rejectionReason && (
            <Alert variant="destructive">
              <AlertDescription>
                {t('Sent back: {reason}', { reason: expense.rejectionReason })}
              </AlertDescription>
            </Alert>
          )}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            <Fact label={t('Date')}>{formatTimelessDate(expense.date as TimelessDateString)}</Fact>
            <Fact label={t('VAT in it')}>
              {expense.vat && <bdi dir="ltr">{expense.vat.formatted}</bdi>}
            </Fact>
            <Fact label={t('Trip')}>
              {expense.businessTripId ? (
                <Link
                  to={ROUTES.BUSINESS_TRIPS.DETAIL(expense.businessTripId)}
                  className="text-blue-700 hover:underline"
                >
                  <bdi>{expense.businessTripName}</bdi>
                </Link>
              ) : (
                t('Office')
              )}
            </Fact>
            <Fact label={t('Merchant')}>{expense.merchant}</Fact>
            <Fact label={t('Nights')}>{expense.nights}</Fact>
            <Fact label={t('Flight class')}>
              {expense.flightClass && FLIGHT_CLASS_LABELS[expense.flightClass]}
            </Fact>
            <Fact label={t('Price of a business class ticket')}>
              {expense.businessClassPriceUsd && (
                <bdi dir="ltr">${expense.businessClassPriceUsd}</bdi>
              )}
            </Fact>
            <Fact label={t('Days of rental')}>{expense.rentalDays}</Fact>
            <Fact label={t('Comment')}>{expense.description}</Fact>
          </dl>
          {netSuite && (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t pt-4">
              <Fact label={t('NetSuite category')}>{booking?.category}</Fact>
              <Fact label={t('Account')}>
                {booking?.accountNumber && (
                  <bdi>
                    {[booking.accountNumber, booking.accountName].filter(Boolean).join(' ')}
                  </bdi>
                )}
              </Fact>
              <Fact label={t('Tax code')}>
                {booking?.taxCode ?? t('The one of the NetSuite category')}
                {canDo('setTaxCode', expense, { isOwner, netSuite }) && (
                  <Button
                    variant="link"
                    className="ms-2 h-auto p-0"
                    onClick={() => onAction('setTaxCode')}
                  >
                    {t('Change')}
                  </Button>
                )}
              </Fact>
              <Fact label={t('Record in NetSuite')}>
                {expense.netSuiteDocument && <NetSuiteState document={expense.netSuiteDocument} />}
              </Fact>
            </dl>
          )}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t pt-4">
            <Fact label={t('Sent by the employee')}>
              {expense.submittedAt && formatDayOf(expense.submittedAt)}
            </Fact>
            <Fact label={t('Approved by the manager')}>
              {expense.managerApprovedAt && formatDayOf(expense.managerApprovedAt)}
            </Fact>
            <Fact label={isSentBack ? t('Sent back') : t('Approved by the bookkeeper')}>
              {expense.decidedAt && formatDayOf(expense.decidedAt)}
            </Fact>
            <Fact label={t('In the books')}>
              {expense.charge && (
                <Link
                  to={ROUTES.CHARGES.DETAIL(expense.charge.id)}
                  className="text-blue-700 hover:underline"
                >
                  {t('Open the charge')}
                </Link>
              )}
            </Fact>
          </dl>
        </div>
      </div>
      {actions.length > 0 && (
        <footer className="flex flex-wrap gap-2 border-t px-6 py-4">
          {actions.map(({ action, label, movesOn }, index) => (
            <Button
              key={action}
              variant={index === 0 && movesOn ? 'default' : 'outline'}
              disabled={busy}
              onClick={() => onAction(action)}
            >
              {label}
            </Button>
          ))}
        </footer>
      )}
    </FormPanel>
  );
}

function Receipt({ expense }: { expense: ExpenseRow }): ReactElement {
  const url = expense.receiptUrl ?? expense.receiptImageUrl;
  if (!url) {
    return (
      <div className="flex min-h-48 items-center justify-center rounded-md border border-dashed text-hc-fg-2">
        {t('No receipt')}
      </div>
    );
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="flex min-h-48 items-start justify-center overflow-hidden rounded-md border bg-gray-50 hover:border-gray-400"
      aria-label={t('Open the receipt')}
    >
      <FilePicture
        src={expense.receiptImageUrl}
        alt=""
        className="max-h-[70vh] w-full object-contain"
        fallback={
          <span className="flex items-center gap-2 self-center text-blue-700">
            <FileText className="size-5" aria-hidden="true" />
            {t('Open the receipt')}
          </span>
        }
      />
    </a>
  );
}
