import { useCallback, useMemo, useState, type ComponentProps, type ReactElement } from 'react';
import { Receipt } from 'lucide-react';
import { graphql } from 'react-relay';
import type { DocumentType } from '../../../gql/schema-types.js';
import { t } from '../../../i18n/index.js';
import type { PreviewDocumentModalByChargeQuery } from '../../../relay/__generated__/PreviewDocumentModalByChargeQuery.graphql.js';
import type { PreviewDocumentModalByDocumentQuery } from '../../../relay/__generated__/PreviewDocumentModalByDocumentQuery.graphql.js';
import { useFormQuery } from '../../../relay/form-query.js';
import { AccounterSpinner } from '../../ui/accounter-spinner.js';
import { Button } from '../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../ui/dialog.js';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/tooltip.js';
import { GenerateDocument } from '../documents/issue-document/index.js';
import { convertNewDocumentDraftFragmentIntoPreviewDocumentInput } from '../forms/issue-document/document-draft.js';
import type { PreviewDocumentInput } from '../forms/issue-document/types/document.js';

const byChargeQuery = graphql`
  query PreviewDocumentModalByChargeQuery($chargeId: UUID!) {
    newDocumentDraftByCharge(chargeId: $chargeId) {
      ...DocumentDraft_draft @relay(mask: false)
    }
  }
`;

const byDocumentQuery = graphql`
  query PreviewDocumentModalByDocumentQuery($documentId: UUID!, $type: DocumentType) {
    newDocumentDraftByDocument(documentId: $documentId, type: $type) {
      ...DocumentDraft_draft @relay(mask: false)
    }
  }
`;

type Props = {
  open?: boolean;
  setOpen?: (open: boolean) => void;
  tooltip?: string;
  chargeId?: string;
  documentId?: string;
  documentType?: DocumentType;
  /**
   * Hands the edited draft back instead of issuing it (see {@link GenerateDocument}). Pass
   * `onIssued` — not this — to be notified when a document was actually issued.
   */
  onDone?: (draft: PreviewDocumentInput) => void;
  /** Called once a document was successfully issued, so hosts can refresh the affected charge. */
  onIssued?: () => void;
  trigger?: ReactElement;
} & Omit<ComponentProps<typeof GenerateDocument>, 'onClose'>;

export function PreviewDocumentModal({
  open: externalOpen = false,
  setOpen: setExternalOpen,
  tooltip,
  chargeId,
  documentId,
  documentType,
  onDone,
  onIssued,
  trigger,
  ...props
}: Props): ReactElement {
  const [internalOpen, setInternalOpen] = useState(false);

  // handle internal/external open state
  const open = useMemo(
    () => (setExternalOpen ? externalOpen : internalOpen),
    [externalOpen, internalOpen, setExternalOpen],
  );
  const setOpen = useCallback(
    (open: boolean) => {
      if (setExternalOpen) {
        setExternalOpen(open);
      } else {
        setInternalOpen(open);
      }
    },
    [setExternalOpen],
  );

  // Drafted from the books as they are now, on each opening. Then it is the user's to edit.
  const { data: dataByCharge, fetching: fetchingByCharge } =
    useFormQuery<PreviewDocumentModalByChargeQuery>(
      byChargeQuery,
      { chargeId: chargeId || '' },
      { pause: !chargeId || !open },
    );
  const { data: dataByDocument, fetching: fetchingByDocument } =
    useFormQuery<PreviewDocumentModalByDocumentQuery>(
      byDocumentQuery,
      { documentId: documentId || '', type: documentType },
      { pause: !documentId || !open },
    );

  const documentDraftDraft =
    dataByCharge?.newDocumentDraftByCharge ?? dataByDocument?.newDocumentDraftByDocument;

  const initialFormData = useMemo<Partial<PreviewDocumentInput> | undefined>(() => {
    if (documentDraftDraft) {
      return convertNewDocumentDraftFragmentIntoPreviewDocumentInput(
        documentDraftDraft,
        documentType,
      );
    }
    if ('initialFormData' in props && props.initialFormData) {
      return props.initialFormData;
    }
    return undefined;
  }, [documentDraftDraft, documentType, props]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {(!setExternalOpen || !!trigger) && (
        <Tooltip>
          <TooltipTrigger asChild>
            <DialogTrigger asChild onClick={e => e.stopPropagation()}>
              {trigger ?? (
                <Button className="size-7.5" variant="ghost">
                  <Receipt className="size-5" />
                </Button>
              )}
            </DialogTrigger>
          </TooltipTrigger>
          <TooltipContent>
            <p>{tooltip || t('Issue new document')}</p>
          </TooltipContent>
        </Tooltip>
      )}
      <DialogContent
        className="w-[90vw] sm:max-w-[95%] max-h-[90vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <DialogHeader>
          <DialogTitle>{t('Issue New Document')}</DialogTitle>
        </DialogHeader>
        {fetchingByCharge || fetchingByDocument ? (
          <AccounterSpinner />
        ) : (
          <GenerateDocument
            initialFormData={initialFormData}
            onDone={
              onDone
                ? value => {
                    onDone(value);
                    setOpen(false);
                  }
                : undefined
            }
            onIssued={onIssued}
            onClose={() => setOpen(false)}
            chargeId={chargeId}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
