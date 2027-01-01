import { useState, type ReactElement } from 'react';
import { Send } from 'lucide-react';
import {
  outcomeTitle,
  useIssueMonthlyDocuments,
  type IssueOutcome,
} from '../../../../hooks/use-issue-monthly-documents.js';
import { t } from '../../../../i18n/index.js';
import { serverText } from '../../../../i18n/server-text.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Button } from '../../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../ui/dialog.js';
import { Spinner } from '../../../ui/spinner.js';
import type { PreviewDocumentInput } from '../../forms/issue-document/types/document.js';
import { ReviewedDocuments } from './reviewed-documents.js';
import { useIssueReview } from './use-issue-review.js';

/**
 * Keeps the key that opened a dialog from pressing something in it: nothing has the focus until the
 * person moves it. By itself the dialog would give it to its first button.
 */
export function focusDialogItself(event: Event): void {
  event.preventDefault();
  (event.target as HTMLElement).focus();
}

/** What came of `count` documents when not every one went out, or null when no answer came. */
type Sent = { count: number; outcome: IssueOutcome | null };

type Props = {
  documents: readonly PreviewDocumentInput[];
  /** Closed without sending anything. */
  onClose: () => void;
  /** Closed after the documents were sent, whatever came of it. */
  onSent: () => void;
};

/**
 * The last step before documents are issued and emailed: each one as it will be sent, who gets it,
 * and what the server found about it. What was issued already, or cannot be issued, is left out.
 * Mounted is open. Every batch is sent from here.
 */
export function IssueReviewDialog({ documents, onClose, onSent }: Props): ReactElement {
  const review = useIssueReview(documents, { sendEmail: true });
  const { issueDocuments, fetching: isIssuing } = useIssueMonthlyDocuments();
  const [sent, setSent] = useState<Sent | null>(null);

  const send = () =>
    review.sendOnce(async generateDocumentsInfo => {
      const outcome = await issueDocuments({ generateDocumentsInfo });
      if (outcome?.failures.length === 0) {
        onSent();
      } else {
        setSent({ count: generateDocumentsInfo.length, outcome });
      }
      return { mayRetry: false };
    });
  const close = () => {
    if (sent) {
      onSent();
    } else if (!isIssuing) {
      onClose();
    }
  };

  const count = review.toIssue.length;
  return (
    <Dialog open onOpenChange={open => !open && close()}>
      <DialogContent
        className="flex max-h-[90vh] flex-col outline-none sm:max-w-2xl"
        showCloseButton={!isIssuing}
        onOpenAutoFocus={focusDialogItself}
        onPointerDownOutside={event => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>
            {documents.length === 1
              ? t('Review 1 document')
              : t('Review {count} documents', { count: documents.length })}
          </DialogTitle>
          <DialogDescription>
            {t(
              'Each one is emailed to its client as soon as it is issued. It cannot be taken back, only credited.',
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 overflow-y-auto">
          {sent ? <NotAllIssued {...sent} /> : <ReviewedDocuments review={review} />}
        </div>
        <DialogFooter>
          <Button type="button" variant="secondary" disabled={isIssuing} onClick={close}>
            {sent ? t('Close') : t('Cancel')}
          </Button>
          {!sent && count > 0 && (
            <Button
              type="button"
              disabled={!review.canSend || isIssuing}
              onClick={() => void send()}
            >
              {isIssuing ? <Spinner /> : <Send />}
              {count === 1
                ? t('Issue and email 1 document')
                : t('Issue and email {count} documents', { count })}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NotAllIssued({ count, outcome }: Sent): ReactElement {
  return (
    <Alert variant="destructive">
      <AlertTitle>{outcomeTitle(count, outcome)}</AlertTitle>
      <AlertDescription>
        {outcome ? (
          <ul className="space-y-1">
            {outcome.failures.map(failure => (
              <li key={failure} className="wrap-anywhere">
                {serverText(failure)}
              </li>
            ))}
          </ul>
        ) : (
          t(
            'No answer came back. Look at what the list says was issued before you try again. What was issued is not issued twice.',
          )
        )}
      </AlertDescription>
    </Alert>
  );
}
