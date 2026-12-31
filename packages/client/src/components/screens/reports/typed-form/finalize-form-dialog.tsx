import { useState, type ReactElement } from 'react';
import { Stamp } from 'lucide-react';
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
  /** What the dialog says of the form, in the interface language */
  texts: {
    title: string;
    description: string;
    /** Why the year is not over yet; null when it is */
    notEnded: string | null;
    /** The question the reason answers */
    whyAsIs: string;
  };
  /** Finalizes the year; resolves to whether it did. `reason` is null when none is needed */
  finalize: (reason: string | null) => Promise<boolean>;
  finalizing: boolean;
  /** The checks of the draft that fail: finalizing with any of them needs a typed reason */
  failedChecks: readonly { readonly key: string; readonly message: string }[];
  /** The year already has a final copy */
  again: boolean;
  onFinalized: () => void;
  /** Reads the draft and its checks again, when the dialog opens and after a refusal */
  onRefresh: () => unknown;
  refreshing: boolean;
};

/**
 * The Finalize button of a computed form and the dialog it opens. It follows the dialog of the tax
 * adjustment document: what finalizing does, the checks that fail, and the reason the server
 * asks for when one fails or the year has not ended.
 */
export function FinalizeFormDialog({
  texts,
  finalize,
  finalizing,
  failedChecks,
  again,
  onFinalized,
  onRefresh,
  refreshing,
}: Props): ReactElement {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const checksFail = failedChecks.length > 0;
  const needsReason = checksFail || texts.notEnded !== null;
  const typedReason = reason.trim();

  const confirm = async () => {
    if (await finalize(needsReason ? typedReason : null)) {
      setOpen(false);
      onFinalized();
      return;
    }
    void onRefresh();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (next) {
          setReason('');
          void onRefresh();
        }
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" variant="outline" data-testid="open-finalize">
          <Stamp className="size-4" />
          {again ? t('Finalize again') : t('Finalize')}
        </Button>
      </DialogTrigger>
      <DialogContent data-testid="finalize-dialog">
        <DialogHeader>
          <DialogTitle>{texts.title}</DialogTitle>
          <DialogDescription>{texts.description}</DialogDescription>
        </DialogHeader>
        <p className="text-sm" data-testid="finalize-replaces">
          {again
            ? t('The year gets a new final copy. The earlier one is kept in the records.')
            : t('Finalizing the year again later stores a new final copy.')}
        </p>
        {texts.notEnded !== null && (
          <p className="text-sm font-medium text-red-700" data-testid="finalize-not-ended">
            {texts.notEnded}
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
            <Label htmlFor="finalize-form-reason">{texts.whyAsIs}</Label>
            <Textarea
              id="finalize-form-reason"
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
            disabled={finalizing || refreshing || (needsReason && typedReason === '')}
            data-testid="confirm-finalize"
            onClick={() => void confirm()}
          >
            {finalizing && <Spinner />}
            {again ? t('Finalize again') : t('Finalize')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
