import { useState, type FormEvent, type ReactElement } from 'react';
import { t } from '../../i18n/index.js';
import { Button } from '../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog.js';
import { Label } from '../ui/label.js';
import { Spinner } from '../ui/spinner.js';
import { Textarea } from '../ui/textarea.js';

/** Asks why an expense goes back to its employee, who sees the answer. Mounted is open. */
export function SendBackDialog({
  employeeName,
  sending,
  onClose,
  onSend,
}: {
  employeeName: string;
  sending: boolean;
  onClose: () => void;
  onSend: (reason: string) => void;
}): ReactElement {
  const [reason, setReason] = useState('');

  function onSubmit(event: FormEvent): void {
    event.preventDefault();
    if (reason.trim()) {
      onSend(reason.trim());
    }
  }

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t('Send the expense back')}</DialogTitle>
            <DialogDescription>
              {t('{name} sees what you write, and can correct the expense and send it again.', {
                name: employeeName,
              })}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1">
            <Label htmlFor="send-back-reason">{t('What is wrong with it')}</Label>
            <Textarea
              id="send-back-reason"
              value={reason}
              onChange={event => setReason(event.target.value)}
              rows={3}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={!reason.trim() || sending}>
              {sending && <Spinner />}
              {t('Send back')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
