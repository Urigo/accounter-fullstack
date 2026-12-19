import { useState, type ReactElement } from 'react';
import { useSearchParams } from 'react-router-dom';
import { t } from '../../../i18n/index.js';
import { GenerateDocument } from '../../common/documents/issue-document/index.js';
import { PreviewDocumentModal } from '../../common/modals/preview-document-modal.js';
import { PageLayout } from '../../layout/page-layout.js';

/**
 * `/documents/issue-document?chargeId=<id>` opens the issue dialog with the charge's draft filled in,
 * the same draft as the charge's "Issue Document" action, so a link from outside Accounter can lead
 * straight to it. Nothing is issued until the user confirms in the dialog.
 */
export const IssueDocumentScreen = (): ReactElement => {
  const [searchParams] = useSearchParams();
  const chargeId = searchParams.get('chargeId') || undefined;
  const [draftOpen, setDraftOpen] = useState(!!chargeId);

  return (
    <PageLayout title={t('New Document')} description={t('Issue a document for a client')}>
      <GenerateDocument onClose={() => {}} />
      {chargeId && (
        <PreviewDocumentModal chargeId={chargeId} open={draftOpen} setOpen={setDraftOpen} />
      )}
    </PageLayout>
  );
};
