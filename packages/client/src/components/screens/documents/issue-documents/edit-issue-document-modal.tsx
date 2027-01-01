import { lazy, Suspense, useEffect, useState, type ReactElement } from 'react';
import { Edit } from 'lucide-react';
import { t } from '../../../../i18n/index.js';
import type { PreviewDocumentInput } from '../../../common/forms/issue-document/types/document.js';
import { AccounterSpinner } from '../../../ui/accounter-spinner.js';
import { Button } from '../../../ui/button.js';
import { Dialog, DialogContent, DialogTrigger } from '../../../ui/dialog.js';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../../ui/tooltip.js';

// The form and its preview bring more code than the list that opens them.
const loadContent = () => import('./edit-issue-document-content.js');
const EditIssueDocumentContent = lazy(() =>
  loadContent().then(m => ({ default: m.EditIssueDocumentContent })),
);

type Props = {
  onApprove: (draft: PreviewDocumentInput) => void;
  draft: PreviewDocumentInput;
};

export function EditIssueDocumentModal({ onApprove, draft }: Props): ReactElement {
  const [open, setOpen] = useState(false);
  // Once the list is on screen, so that the dialog opens at once
  useEffect(() => void loadContent(), []);

  const onApproveHandler = (document: PreviewDocumentInput) => {
    onApprove(document);
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild type="button">
        <Tooltip>
          <TooltipTrigger asChild type="button">
            <Button
              className="size-7.5"
              variant="secondary"
              aria-label={t('Edit document')}
              onClick={() => setOpen(curr => !curr)}
              type="button"
            >
              <Edit className="size-5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            <p>{t('Edit document')}</p>
          </TooltipContent>
        </Tooltip>
      </DialogTrigger>
      <DialogContent className="w-7xl sm:max-w-[95%] max-h-[90vh] overflow-y-auto">
        <div className="min-h-screen bg-gray-50 p-4">
          <div className="max-w-7xl mx-auto">
            <div className="mb-6">
              <h1 className="text-3xl font-bold text-gray-900">{t('Edit Document')}</h1>
              <p className="text-gray-600 mt-2">
                {t('Modify and preview your accounting document before issuing')}
              </p>
            </div>

            <Suspense fallback={<AccounterSpinner className="mx-auto" />}>
              <EditIssueDocumentContent onApprove={onApproveHandler} draft={draft} />
            </Suspense>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
