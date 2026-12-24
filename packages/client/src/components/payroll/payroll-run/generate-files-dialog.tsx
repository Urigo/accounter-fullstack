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

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  month: PayrollMonth;
  /** called after files were generated, so the run's file list is read again */
  onGenerated: () => void;
};

/**
 * Produces the files of a finalized run again: a pension uniform file per fund, the Bituach Leumi
 * report, Form 102 and the MASAV transfer dated on the payment date. Files whose data is missing
 * are skipped, each with the reason.
 */
export function GenerateFilesDialog({
  open,
  onOpenChange,
  month,
  onGenerated,
}: Props): ReactElement {
  const [paymentDate, setPaymentDate] = useState(() => defaultPaymentDate(month));
  const [result, setResult] = useState<GeneratedRunFiles | null>(null);
  const { fetching, execute } = useGeneratePayrollRunFiles();

  const generate = async (): Promise<void> => {
    const generated = await execute({ month, paymentDate: toTimelessDate(paymentDate) });
    if (generated) {
      setResult(generated);
      onGenerated();
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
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
                  {result.skipped.map((skipped, index) => (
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
