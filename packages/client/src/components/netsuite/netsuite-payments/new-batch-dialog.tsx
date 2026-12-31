import { useMemo, useState, type FormEvent, type ReactElement } from 'react';
import { TriangleAlert } from 'lucide-react';
import { NetSuitePaymentMethod } from '../../../gql/schema-types.js';
import { formatTimelessDateString, type TimelessDateString } from '../../../helpers/dates.js';
import { useCreateNetSuitePaymentBatch } from '../../../hooks/use-netsuite-payments.js';
import { t } from '../../../i18n/index.js';
import { ComboBox } from '../../common/inputs/combo-box.js';
import { LoadErrorAlert } from '../../common/load-error-alert.js';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.js';
import { Spinner } from '../../ui/spinner.js';
import { formatNetSuiteTotals } from '../amounts.js';
import {
  accountOptions,
  PAYMENT_ACCOUNT_TYPES,
  type Account,
} from '../netsuite-settings/settings-model.js';
import {
  fitsBankFile,
  isPaidBack,
  newBatchName,
  toPay,
  type Payable,
  type PayableEdit,
} from './payment-model.js';

function payeeNames(payables: readonly Payable[]): string {
  return [...new Set(payables.map(({ entityName }) => entityName))].join(', ');
}

function Warning({ text }: { text: string }): ReactElement {
  return (
    <Alert className="border-amber-300 bg-amber-50">
      <TriangleAlert className="size-4" />
      <AlertDescription>
        <p>{text}</p>
      </AlertDescription>
    </Alert>
  );
}

/** Puts what was chosen into one batch, which is paid together. Mounted is open. */
export function NewBatchDialog({
  payables,
  edits,
  accounts,
  settings,
  batchNames,
  paymentDate,
  onPaymentDateChange,
  rates,
  onClose,
  onCreated,
}: {
  payables: readonly Payable[];
  edits: ReadonlyMap<string, PayableEdit>;
  accounts: readonly Account[];
  settings: { subsidiaryId: string | null; paymentAccountId: string | null };
  batchNames: readonly string[];
  paymentDate: TimelessDateString;
  onPaymentDateChange: (date: string) => void;
  /** Another payment date can mean another rate of withheld tax, so they are read again */
  rates: { loading: boolean; error: Error | undefined };
  onClose: () => void;
  onCreated: () => void;
}): ReactElement {
  const today = formatTimelessDateString(new Date());
  const left = useMemo(() => payables.filter(payable => !fitsBankFile(payable)), [payables]);
  const [method, setMethod] = useState<NetSuitePaymentMethod>(
    left.length === payables.length ? NetSuitePaymentMethod.Other : NetSuitePaymentMethod.Masav,
  );
  const [writtenName, setWrittenName] = useState<string | null>(null);
  const [accountId, setAccountId] = useState<string | null>(settings.paymentAccountId);
  const { fetching, createNetSuitePaymentBatch } = useCreateNetSuitePaymentBatch();

  const isFile = method === NetSuitePaymentMethod.Masav;
  const paid = isFile ? payables.filter(fitsBankFile) : payables;
  // a bank file never has those that were paid back
  const paidBack = paid.filter(isPaidBack);
  const withCredit = paid.filter(({ unusedCredit }) => unusedCredit > 0);
  const name = writtenName ?? newBatchName(method, paymentDate, batchNames);
  const amounts = paid.map(payable => ({
    amount: toPay(payable, edits.get(payable.id)).amount,
    currency: payable.currency,
  }));

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    const isCreated = await createNetSuitePaymentBatch({
      name: name.trim(),
      paymentDate,
      method,
      paymentAccountId: accountId,
      items: paid.map(payable => {
        const { gross, rate } = toPay(payable, edits.get(payable.id));
        return { payableId: payable.id, amount: gross, withholdingRate: rate };
      }),
    });
    if (isCreated) {
      onCreated();
      onClose();
    }
  }

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={event => void submit(event)} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t('Make a payment batch')}</DialogTitle>
            <DialogDescription>
              {paid.length === 1
                ? t('1 chosen, {total}', { total: formatNetSuiteTotals(amounts) })
                : t('{count} chosen, {total}', {
                    count: paid.length,
                    total: formatNetSuiteTotals(amounts),
                  })}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="batch-method">{t('How it is paid')}</Label>
            <Select
              value={method}
              onValueChange={value => setMethod(value as NetSuitePaymentMethod)}
            >
              <SelectTrigger id="batch-method" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NetSuitePaymentMethod.Masav}>
                  {t('With a MASAV file for the bank')}
                </SelectItem>
                <SelectItem value={NetSuitePaymentMethod.Other}>
                  {t('Another way, such as a wire transfer')}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          {isFile && left.length > 0 && (
            <Warning
              text={t('A bank file cannot pay these, so they are left out: {names}', {
                names: payeeNames(left),
              })}
            />
          )}
          {paidBack.length > 0 && (
            <Warning
              text={t(
                'These already got the money back, so do not transfer it again. The batch only tells NetSuite about it: {names}',
                { names: payeeNames(paidBack) },
              )}
            />
          )}
          {withCredit.length > 0 && (
            <Warning
              text={t(
                'These have credits or advances that nobody set off in NetSuite yet. Set them off there first, or pay less: {names}',
                { names: payeeNames(withCredit) },
              )}
            />
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="batch-date">{t('Payment date')}</Label>
              <Input
                id="batch-date"
                type="date"
                value={paymentDate}
                min={isFile ? today : undefined}
                onChange={event => onPaymentDateChange(event.target.value)}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="batch-name">{t('Name of the batch')}</Label>
              <Input
                id="batch-name"
                dir="ltr"
                maxLength={60}
                value={name}
                onChange={event => setWrittenName(event.target.value)}
                required
              />
            </div>
          </div>
          <ComboBox
            label={t('Pay from')}
            data={accountOptions(accounts, {
              types: PAYMENT_ACCOUNT_TYPES,
              subsidiaryId: settings.subsidiaryId,
              keepId: accountId,
            })}
            value={accountId}
            onChange={setAccountId}
            placeholder={t('Choose')}
          />
          <LoadErrorAlert
            error={rates.error}
            title={t('Could not read what to withhold on this date')}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('Cancel')}
            </Button>
            <Button
              type="submit"
              disabled={
                fetching ||
                rates.loading ||
                !!rates.error ||
                paid.length === 0 ||
                !accountId ||
                !name.trim()
              }
            >
              {(fetching || rates.loading) && <Spinner />}
              {t('Make the batch')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
