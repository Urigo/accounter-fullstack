import { useEffect, useState, type ComponentProps, type ReactElement } from 'react';
import { format, subMonths } from 'date-fns';
import { Receipt } from 'lucide-react';
import { graphql } from 'react-relay';
import { AccounterLoader, type PreviewDocumentInput } from '@/components/common/index.js';
import { EditIssueDocumentContent } from '@/components/screens/documents/issue-documents/edit-issue-document-content.js';
import type { TimelessDateString } from '@/helpers/dates.js';
import { t } from '../../../i18n/index.js';
import type { IssueDocumentFromContractButtonQuery } from '../../../relay/__generated__/IssueDocumentFromContractButtonQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { IssueReviewDialog } from '../../common/documents/issue-review/issue-review-dialog.js';
import { convertNewDocumentDraftFragmentIntoPreviewDocumentInput } from '../../common/forms/issue-document/document-draft.js';
import { Button } from '../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../ui/dialog.js';

const issueDocumentFromContractButtonQuery = graphql`
  query IssueDocumentFromContractButtonQuery($issueMonth: TimelessDate!, $contractId: UUID!) {
    periodicalDocumentDraftsByContracts(issueMonth: $issueMonth, contractIds: [$contractId]) {
      ...DocumentDraft_draft @relay(mask: false)
    }
  }
`;

type Props = ComponentProps<typeof Button> & {
  contractId: string;
};

export const IssueDocumentFromContractModal = ({ contractId }: Props): ReactElement => {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [documentDraft, setDocumentDraft] = useState<PreviewDocumentInput | undefined>(undefined);
  const [reviewed, setReviewed] = useState<PreviewDocumentInput | null>(null);
  const issueMonth = format(subMonths(new Date(), 1), 'yyyy-MM-dd') as TimelessDateString;

  // Opening the dialog fetches the drafts, unless they were fetched in the last 30 seconds.
  const [{ data, fetching }] = useSectionQuery<IssueDocumentFromContractButtonQuery>(
    issueDocumentFromContractButtonQuery,
    {
      issueMonth,
      contractId,
    },
    { pause: !isDialogOpen },
  );

  useEffect(() => {
    if (data?.periodicalDocumentDraftsByContracts?.length) {
      const draft = convertNewDocumentDraftFragmentIntoPreviewDocumentInput(
        data.periodicalDocumentDraftsByContracts[0],
      );
      setDocumentDraft(draft);
    } else if (data) {
      setDocumentDraft(undefined);
    }
  }, [data, setDocumentDraft]);

  return (
    <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
      <DialogTrigger asChild>
        <Button
          className="size-7.5"
          variant="ghost"
          aria-label={t('Issue Document for Contract')}
          title={t('Issue Document for Contract')}
        >
          <Receipt className="size-5" />
        </Button>
      </DialogTrigger>
      <DialogContent className="w-[90vw] sm:max-w-[95%] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('Issue Document for Contract')}</DialogTitle>
          <DialogDescription>
            {t('Issue periodically documents based on contract')}
          </DialogDescription>
        </DialogHeader>
        {fetching ? (
          <AccounterLoader />
        ) : documentDraft ? (
          <EditIssueDocumentContent
            draft={documentDraft}
            onApprove={setReviewed}
            approveLabel={t('Review and issue')}
            needsPreview
          />
        ) : (
          <div className="text-center p-4 text-muted-foreground">
            {t('No document draft available to issue for this contract and period.')}
          </div>
        )}
        {reviewed && (
          <IssueReviewDialog
            documents={[reviewed]}
            onClose={() => setReviewed(null)}
            onSent={() => {
              setReviewed(null);
              setIsDialogOpen(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
};
