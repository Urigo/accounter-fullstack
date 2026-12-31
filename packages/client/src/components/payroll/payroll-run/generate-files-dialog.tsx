import { useState, type ReactElement } from 'react';
import { AlertTriangle, FileCheck2 } from 'lucide-react';
import {
  addMonths,
  formatMonth,
  RUN_FILE_LABELS,
  toTimelessDate,
  type PayrollMonth,
} from '../../../helpers/payroll.js';
import {
  useGeneratePayrollRunFiles,
  type GeneratedRunFiles,
} from '../../../hooks/use-payroll-run-mutations.js';
import { t, tc } from '../../../i18n/index.js';
import { serverText } from '../../../i18n/server-text.js';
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
import { EmployerSettingsButton } from '../employer-settings.js';

/** The usual salary payment date of a month: the 9th of the month after it. */
export function defaultPaymentDate(month: PayrollMonth): string {
  return `${addMonths(month, 1)}-09`;
}

/** The skipped files, each reason once: the funds of a month often miss the same details. */
function reasonsOf({ skipped }: GeneratedRunFiles): GeneratedRunFiles['skipped'] {
  return [...new Map(skipped.map(file => [`${file.kind}: ${file.reason}`, file])).values()];
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  month: PayrollMonth;
  /** called after files were generated, so the run's file list is read again */
  onGenerated: () => void;
};

/**
 * Produces the files of an approved or finalized run: a pension uniform file per fund, the Bituach
 * Leumi report, Form 102 and the MASAV transfer dated on the payment date. Files whose data is
 * missing are skipped, each with the reason.
 *
 * A pension file states the transfer that paid the fund. Its date and reference are asked for
 * because the file is often sent before the bank transaction is on the salary charge.
 */
export function GenerateFilesDialog({
  open,
  onOpenChange,
  month,
  onGenerated,
}: Props): ReactElement {
  const [paymentDate, setPaymentDate] = useState(() => defaultPaymentDate(month));
  const [fundsPaymentDate, setFundsPaymentDate] = useState('');
  const [fundsPaymentReference, setFundsPaymentReference] = useState('');
  const [result, setResult] = useState<GeneratedRunFiles | null>(null);
  const { fetching, execute } = useGeneratePayrollRunFiles();

  const generate = async (): Promise<void> => {
    const generated = await execute({
      month,
      paymentDate: toTimelessDate(paymentDate),
      fundsPaymentDate: fundsPaymentDate ? toTimelessDate(fundsPaymentDate) : null,
      fundsPaymentReference: fundsPaymentReference.trim() || null,
    });
    if (generated) {
      setResult(generated);
      onGenerated();
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {t('Generate the files of {month}', { month: formatMonth(month) })}
          </DialogTitle>
          <DialogDescription>
            {t(
              'Replaces the run’s earlier files. The MASAV transfer is dated on the payment date.',
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="payroll-payment-date">{t('Salary payment date')}</Label>
          <Input
            id="payroll-payment-date"
            type="date"
            className="w-48"
            value={paymentDate}
            onChange={event => setPaymentDate(event.target.value)}
          />
        </div>

        <fieldset className="flex flex-col gap-3 rounded-md border p-3">
          <legend className="px-1 text-sm font-medium">
            {t('Transfer to the pension and training funds')}
          </legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="payroll-funds-payment-date">{t('Date of the transfer')}</Label>
              <Input
                id="payroll-funds-payment-date"
                type="date"
                value={fundsPaymentDate}
                onChange={event => setFundsPaymentDate(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="payroll-funds-payment-reference">
                {t('Bank reference (אסמכתא)')}
              </Label>
              <Input
                id="payroll-funds-payment-reference"
                dir="ltr"
                maxLength={50}
                value={fundsPaymentReference}
                onChange={event => setFundsPaymentReference(event.target.value)}
              />
            </div>
          </div>
          <p className="text-xs text-gray-500">
            {t(
              'The pension files state it. Leave a field empty to take it from the month’s salary charge; before the charge has the transfer, the date is the 15th.',
            )}
          </p>
        </fieldset>

        {result && (
          <div className="flex flex-col gap-3 text-sm" data-testid="generated-files">
            {result.files.length > 0 && (
              <div>
                <p className="font-medium">{t('Generated')}</p>
                <ul className="mt-1 flex flex-col gap-1">
                  {result.files.map(file => (
                    <li key={file.id} className="flex items-center gap-2">
                      <FileCheck2 className="size-4 shrink-0 text-green-700" />
                      {RUN_FILE_LABELS[file.kind] ?? file.kind}
                      <span className="truncate text-xs text-gray-500">{file.fileName}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {result.skipped.length > 0 && (
              <div data-testid="skipped-files">
                <p className="font-medium">{tc('plural', 'Skipped')}</p>
                <ul className="mt-1 flex flex-col gap-1">
                  {reasonsOf(result).map((skipped, index) => (
                    <li
                      key={`${skipped.kind}-${skipped.fundId ?? index}`}
                      className="flex items-start gap-2"
                    >
                      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
                      <span>
                        <span className="font-medium">
                          {RUN_FILE_LABELS[skipped.kind] ?? skipped.kind}
                        </span>
                        : {serverText(skipped.reason)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {result.files.length === 0 && result.skipped.length === 0 && (
              <p className="text-gray-500">{t('Nothing to generate for this run.')}</p>
            )}
          </div>
        )}

        <DialogFooter className="items-center">
          {result && result.skipped.length > 0 && (
            <div className="me-auto">
              <EmployerSettingsButton canEdit />
            </div>
          )}
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {result ? t('Close') : t('Cancel')}
          </Button>
          <Button disabled={fetching || !paymentDate} onClick={generate}>
            {result ? t('Generate again') : t('Generate files')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
