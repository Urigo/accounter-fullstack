import { useId, useState, type ReactElement } from 'react';
import { Send } from 'lucide-react';
import { t } from '../../../../i18n/index.js';
import { Button } from '../../../ui/button.js';
import { Checkbox } from '../../../ui/checkbox.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../ui/dialog.js';
import { Label } from '../../../ui/label.js';
import { Spinner } from '../../../ui/spinner.js';
import { Textarea } from '../../../ui/textarea.js';
import type { PreviewDocumentInput } from '../../forms/issue-document/types/document.js';
import { focusDialogItself } from '../issue-review/issue-review-dialog.js';
import { ReviewedDocuments } from '../issue-review/reviewed-documents.js';
import { useIssueReview } from '../issue-review/use-issue-review.js';

export type EmailChoice = {
  sendEmail: boolean;
  /** A message for the client, above the link to the document. */
  emailContent?: string;
  /** Whether the document is attached to the email. */
  attachment?: boolean;
};

type Props = {
  document: PreviewDocumentInput;
  onClose: () => void;
  /** Resolves to whether the document was issued. */
  onIssue: (document: PreviewDocumentInput, email: EmailChoice) => Promise<boolean>;
};

/**
 * The last step before one document is issued: what the server found about it, and whether the
 * client is emailed. Mounted is open, and it stays open when the document was not issued.
 */
export function IssueDocumentModal({ document, onClose, onIssue }: Props): ReactElement {
  const id = useId();
  const [sendEmail, setSendEmail] = useState(false);
  const [emailContent, setEmailContent] = useState('');
  const [attachment, setAttachment] = useState(true);
  const [isIssuing, setIsIssuing] = useState(false);
  const review = useIssueReview([document], { sendEmail });

  const send = () =>
    review.sendOnce(async ([checked]) => {
      setIsIssuing(true);
      const isIssued = await onIssue(
        checked,
        sendEmail ? { sendEmail, emailContent, attachment } : { sendEmail },
      );
      setIsIssuing(false);
      if (!isIssued) {
        // A notification says why. Whether it can be tried again is for the server to say.
        void review.recheck();
      }
      return { mayRetry: !isIssued };
    });

  return (
    <Dialog open onOpenChange={open => !open && !isIssuing && onClose()}>
      <DialogContent
        className="flex max-h-[90vh] flex-col outline-none sm:max-w-xl"
        showCloseButton={!isIssuing}
        onOpenAutoFocus={focusDialogItself}
        onPointerDownOutside={event => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{t('Issue Document')}</DialogTitle>
          <DialogDescription>
            {t('Once issued it cannot be taken back, only credited.')}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 space-y-4 overflow-y-auto">
          <ReviewedDocuments review={review} />
          {review.leftOut.length === 0 && (
            <fieldset disabled={isIssuing} className="space-y-3">
              <div className="flex items-center gap-2">
                <Checkbox
                  id={`${id}-send`}
                  checked={sendEmail}
                  onCheckedChange={checked => setSendEmail(checked === true)}
                />
                <Label htmlFor={`${id}-send`}>{t('Email it to the client')}</Label>
              </div>
              {sendEmail && (
                <div className="space-y-3 ps-6">
                  <Label htmlFor={`${id}-message`}>{t('Message (optional)')}</Label>
                  <Textarea
                    id={`${id}-message`}
                    dir="auto"
                    value={emailContent}
                    onChange={event => setEmailContent(event.target.value)}
                  />
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id={`${id}-attachment`}
                      checked={attachment}
                      onCheckedChange={checked => setAttachment(checked === true)}
                    />
                    <Label htmlFor={`${id}-attachment`}>{t('Attach document to email')}</Label>
                  </div>
                </div>
              )}
            </fieldset>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="secondary" disabled={isIssuing} onClick={onClose}>
            {t('Cancel')}
          </Button>
          {review.leftOut.length === 0 && (
            <Button
              type="button"
              disabled={!review.canSend || isIssuing}
              onClick={() => void send()}
            >
              {isIssuing ? <Spinner /> : <Send />}
              {sendEmail ? t('Issue and email') : t('Issue without emailing')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
