import { useState, type ReactElement } from 'react';
import { Stamp } from 'lucide-react';
import { formatLongDate } from '../../../../helpers/dates.js';
import { useFinalizeTaxAdjustmentDocument } from '../../../../hooks/use-finalize-tax-adjustment-document.js';
import { t } from '../../../../i18n/index.js';
import { serverText } from '../../../../i18n/server-text.js';
import { Button } from '../../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../../ui/dialog.js';
import { Label } from '../../../ui/label.js';
import { Spinner } from '../../../ui/spinner.js';
import { Textarea } from '../../../ui/textarea.js';

type Props = {
  year: number;
  /** The checks of the draft that fail: finalizing with any of them needs a typed reason */
  failedChecks: readonly { readonly key: string; readonly message: string }[];
  /** The last day of the year (yyyy-mm-dd) when it has not passed yet; null otherwise */
  notEndedUntil?: string | null;
  /** The year already has a final copy */
  again: boolean;
  /** Why the year cannot be finalized right now; the button is disabled and says so */
  blocked?: string;
  onFinalized: () => void;
  /** Reads the draft and its checks again, when the dialog opens and after a refusal */
  onRefresh?: () => unknown;
  refreshing?: boolean;
};

/**
 * The Finalize button of the tax adjustment document and the dialog it opens. It follows the
 * dialog of the financial statements (`financial-statements/finalize-dialog.tsx`): what finalizing
 * does, the checks that fail, and the reason the server asks for when one fails or the year has
 * not ended.
 */
export function FinalizeDocumentDialog({
  year,
  failedChecks,
  notEndedUntil = null,
  again,
  blocked,
  onFinalized,
  onRefresh,
  refreshing = false,
}: Props): ReactElement {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const { fetching, finalizeTaxAdjustmentDocument } = useFinalizeTaxAdjustmentDocument();
  const checksFail = failedChecks.length > 0;
  const needsReason = checksFail || notEndedUntil !== null;
  const typedReason = reason.trim();

  const finalize = async () => {
    const finalized = await finalizeTaxAdjustmentDocument({
      year,
      reason: needsReason ? typedReason : null,
    });
    if (finalized) {
      setOpen(false);
      onFinalized();
      return;
    }
    void onRefresh?.();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (next) {
          setReason('');
          void onRefresh?.();
        }
        setOpen(next);
      }}
    >
      <div className="flex items-center gap-2">
        {blocked && (
          <span className="text-sm text-amber-800" data-testid="finalize-blocked">
            {blocked}
          </span>
        )}
        <DialogTrigger asChild>
          <Button
            type="button"
            variant="outline"
            disabled={blocked !== undefined}
            title={blocked}
            data-testid="open-finalize"
          >
            <Stamp className="size-4" />
            {again ? t('Finalize again') : t('Finalize')}
          </Button>
        </DialogTrigger>
      </div>
      <DialogContent data-testid="finalize-dialog">
        <DialogHeader>
          <DialogTitle>
            {again
              ? t('Finalize the tax adjustment document of {year} again?', { year })
              : t('Finalize the tax adjustment document of {year}?', { year })}
          </DialogTitle>
          <DialogDescription>
            {t(
              "The document as computed now is stored as the year's final copy: its figures and its text no longer change with the books or the settings, and it prints without the draft mark.",
            )}
          </DialogDescription>
        </DialogHeader>
        <p className="text-sm" data-testid="finalize-replaces">
          {again
            ? t('The year gets a new final copy. The earlier one is kept in the records.')
            : t('Finalizing the year again later stores a new final copy.')}
        </p>
        {notEndedUntil !== null && (
          <p className="text-sm font-medium text-red-700" data-testid="finalize-not-ended">
            {t(
              'The year {year} has not ended: it ends on {date}, and the books of the year are not whole yet.',
              { year, date: formatLongDate(new Date(`${notEndedUntil}T00:00:00`)) },
            )}
          </p>
        )}
        {checksFail && (
          <div className="flex flex-col gap-3" data-testid="finalize-failed-checks">
            <p className="text-sm font-medium text-red-700">
              {failedChecks.length === 1
                ? t('1 check fails')
                : t('{count} checks fail', { count: failedChecks.length })}
            </p>
            <ul className="list-disc ps-5 text-sm">
              {failedChecks.map(check => (
                <li key={check.key} dir="auto">
                  {serverText(check.message)}
                </li>
              ))}
            </ul>
          </div>
        )}
        {needsReason && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="finalize-document-reason">
              {t('Why is the document finalized as it is?')}
            </Label>
            <Textarea
              id="finalize-document-reason"
              dir="auto"
              rows={3}
              value={reason}
              data-testid="finalize-reason"
              onChange={event => setReason(event.target.value)}
            />
            <p className="text-xs text-gray-500">
              {t('The reason is stored with the final copy.')}
            </p>
          </div>
        )}
        {refreshing && (
          <p
            className="flex items-center gap-2 text-sm text-gray-600"
            data-testid="finalize-checking"
          >
            <Spinner />
            {t('Reading the checks again…')}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            {t('Cancel')}
          </Button>
          <Button
            type="button"
            disabled={fetching || refreshing || (needsReason && typedReason === '')}
            data-testid="confirm-finalize"
            onClick={finalize}
          >
            {fetching && <Spinner />}
            {again ? t('Finalize again') : t('Finalize')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
