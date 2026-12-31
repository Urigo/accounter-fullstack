import { useState, type ReactElement } from 'react';
import { Stamp } from 'lucide-react';
import { formatLongDate } from '../../../../helpers/dates.js';
import { useFinalizeFinancialStatements } from '../../../../hooks/use-finalize-financial-statements.js';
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
  /**
   * The last day of the year (yyyy-mm-dd) when that day has not passed yet: the statements are as
   * of a day still to come, and the server finalizes them only with a reason. Null otherwise.
   */
  notEndedUntil?: string | null;
  /** The year already has a final copy, which this one would replace */
  again: boolean;
  /** Why the year cannot be finalized right now; the button is disabled and says so */
  blocked?: string;
  /** Told once the server stored the final copy */
  onFinalized: () => void;
  /**
   * Reads the draft and its checks again. The dialog asks when it opens and after a finalize that
   * failed, so the checks it lists, and whether a reason is needed, are the server's of now.
   */
  onRefresh?: () => unknown;
  /** The checks are being read again: nothing is confirmed on the ones shown */
  refreshing?: boolean;
};

/**
 * The Finalize button and the dialog it opens: what finalizing does, the checks that fail, whether
 * the year has ended, and, when a check fails or the year has not ended, the reason the server
 * asks for. The year is finalized as the server computes it
 * at that moment, from the saved settings.
 */
export function FinalizeDialog({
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
  const { fetching, finalizeFinancialStatements } = useFinalizeFinancialStatements();
  const checksFail = failedChecks.length > 0;
  const needsReason = checksFail || notEndedUntil !== null;
  const typedReason = reason.trim();

  const finalize = async () => {
    const finalized = await finalizeFinancialStatements({
      year,
      reason: needsReason ? typedReason : null,
    });
    if (finalized) {
      setOpen(false);
      onFinalized();
      return;
    }
    // Refused or failed: often because the checks moved on from the ones listed here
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
              ? t('Finalize the statements of {year} again?', { year })
              : t('Finalize the statements of {year}?', { year })}
          </DialogTitle>
          <DialogDescription>
            {t(
              "The document as computed now is stored as the year's final statements, and next year's statements print its figures as the prior year.",
            )}
          </DialogDescription>
        </DialogHeader>
        <p className="text-sm" data-testid="finalize-replaces">
          {again
            ? t('The final copy the year already has is replaced, and cannot be brought back.')
            : t('Finalizing the year again later replaces this copy.')}
        </p>
        {notEndedUntil !== null && (
          <p className="text-sm font-medium text-red-700" data-testid="finalize-not-ended">
            {t(
              'The year {year} has not ended: these statements are as of {date}, and the books of the year are not whole yet.',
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
            <Label htmlFor="finalize-reason">
              {checksFail && notEndedUntil !== null
                ? t(
                    'Why are the statements finalized although a check fails and the year has not ended?',
                  )
                : checksFail
                  ? t('Why are the statements finalized although a check fails?')
                  : t('Why are the statements finalized before the year has ended?')}
            </Label>
            <Textarea
              id="finalize-reason"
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
