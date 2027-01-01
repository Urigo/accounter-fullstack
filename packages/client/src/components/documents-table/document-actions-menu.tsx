import { useCallback, useState, type ReactElement } from 'react';
import {
  CircleX,
  Copy,
  Edit,
  ExternalLink,
  File,
  Image,
  Link as LinkIcon,
  ListPlus,
  MessageSquarePlus,
  MoreVertical,
  ScanText,
  Trash,
  Unlink,
} from 'lucide-react';
import { Link } from 'react-router';
import { ROUTES } from '@/router/routes.js';
import { DocumentType } from '../../gql/graphql.js';
import { writeToClipboard } from '../../helpers/index.js';
import { t } from '../../i18n/index.js';
import {
  CloseDocumentButton,
  DeleteDocumentButton,
  DocumentImageDrawer,
  PreviewDocumentModal,
  ReprocessDocumentOcrButton,
  UnlinkDocumentButton,
} from '../common/index.js';
import { Button } from '../ui/button.js';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu.js';
import type { DocumentsTableRowType } from './columns.js';

interface DocumentActionsMenuProps {
  document: DocumentsTableRowType;
  /**
   * Show the items that navigate away to the document's charge. Hosts that already live inside a
   * charge (the charge screen's documents accordion, for instance) leave it off.
   */
  withChargeLink?: boolean;
}

function toHref(value?: string | URL | null): string | undefined {
  if (!value) {
    return undefined;
  }
  return typeof value === 'string' ? value : value.href;
}

export function DocumentActionsMenu({
  document,
  withChargeLink = false,
}: DocumentActionsMenuProps): ReactElement {
  const [imageOpen, setImageOpen] = useState(false);
  const [closeDocumentOpen, setCloseDocumentOpen] = useState(false);
  const [issueDocumentOpen, setIssueDocumentOpen] = useState(false);
  const [unlinkOpen, setUnlinkOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [reprocessOcrOpen, setReprocessOcrOpen] = useState(false);

  const chargeId = document.charge?.id;
  const fileHref = toHref(document.file);
  const issuedDocumentStatus =
    'issuedDocumentInfo' in document ? document.issuedDocumentInfo?.status : undefined;
  const isOpenIssuedDocument = issuedDocumentStatus === 'OPEN';
  // Green Invoice issues an invoice-receipt already closed, so a document can still be issued out
  // of one - a credit invoice that cancels it - after it was closed.
  const canIssueOutOfDocument =
    isOpenIssuedDocument ||
    (issuedDocumentStatus === 'CLOSED' && document.documentType === DocumentType.InvoiceReceipt);

  const onCopyChargeLink = useCallback((): void => {
    if (chargeId) {
      void writeToClipboard(`${window.location.origin}${ROUTES.CHARGES.DETAIL(chargeId)}`);
    }
  }, [chargeId]);

  const onCopyDocumentId = useCallback((): void => {
    void writeToClipboard(document.id);
  }, [document.id]);

  return (
    <>
      {/* Non-modal: a modal menu sets `pointer-events: none` on <body>, and the edit-document / image
          drawers (vaul) mount while it is still set. Their Radix layer saves that value and puts it
          back on close, which leaves the whole page unclickable. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('Document actions')}
            onClick={event => event.stopPropagation()}
          >
            <MoreVertical className="size-4" />
          </Button>
        </DropdownMenuTrigger>

        <DropdownMenuContent
          align="start"
          className="w-56"
          onClick={event => event.stopPropagation()}
        >
          <DropdownMenuLabel variant="section">{t('Document')}</DropdownMenuLabel>
          <DropdownMenuItem onSelect={document.editDocument}>
            <Edit className="size-4" />
            {t('Edit Document')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onCopyDocumentId}>
            <Copy className="size-4" />
            {t('Copy Document ID')}
          </DropdownMenuItem>
          {/* Nothing records whether OCR ever ran, so the only precondition that can be checked
              here is that there is still a file to read back. */}
          <DropdownMenuItem
            disabled={!document.file && !document.image}
            onSelect={() => setReprocessOcrOpen(true)}
          >
            <ScanText className="size-4" />
            {t('Re-run OCR')}
          </DropdownMenuItem>
          {/* Only where the table shows discussions: it opens the document's discussions, with a
              composer to start one. */}
          {document.discussions && (
            <DropdownMenuItem onSelect={document.discussions.onOpen}>
              <MessageSquarePlus className="size-4" />
              {t('Start Discussion')}
            </DropdownMenuItem>
          )}

          <DropdownMenuSeparator />

          <DropdownMenuLabel variant="section">{t('Files')}</DropdownMenuLabel>
          <DropdownMenuItem disabled={!document.image} onSelect={() => setImageOpen(true)}>
            <Image className="size-4" />
            {t('View Image')}
          </DropdownMenuItem>
          {fileHref ? (
            <DropdownMenuItem asChild>
              <a href={fileHref} target="_blank" rel="noreferrer">
                <File className="size-4" />
                {t('Open File')}
              </a>
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem disabled>
              <File className="size-4" />
              {t('Open File')}
            </DropdownMenuItem>
          )}

          {withChargeLink && chargeId && (
            <>
              <DropdownMenuSeparator />

              <DropdownMenuLabel variant="section">{t('Charge')}</DropdownMenuLabel>
              <DropdownMenuItem asChild>
                <Link to={ROUTES.CHARGES.DETAIL(chargeId)} target="_blank" rel="noreferrer">
                  <ExternalLink className="size-4" />
                  {t('Open Charge')}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onCopyChargeLink}>
                <LinkIcon className="size-4" />
                {t('Copy Charge Link')}
              </DropdownMenuItem>
            </>
          )}

          {canIssueOutOfDocument && (
            <>
              <DropdownMenuSeparator />

              <DropdownMenuLabel variant="section">{t('Issued Document')}</DropdownMenuLabel>
              {isOpenIssuedDocument && (
                <DropdownMenuItem onSelect={() => setCloseDocumentOpen(true)}>
                  <CircleX className="size-4" />
                  {t('Close Document')}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => setIssueDocumentOpen(true)}>
                <ListPlus className="size-4" />
                {t('Issue Document out of This Document')}
              </DropdownMenuItem>
            </>
          )}

          <DropdownMenuSeparator />

          <DropdownMenuItem disabled={!chargeId} onSelect={() => setUnlinkOpen(true)}>
            <Unlink className="size-4" />
            {t('Unlink Document')}
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => setDeleteOpen(true)}>
            <Trash className="size-4" />
            {t('Delete Document')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <DocumentImageDrawer
        src={document.image}
        opened={imageOpen}
        onClose={(): void => setImageOpen(false)}
      />

      <ReprocessDocumentOcrButton
        documentId={document.id}
        onChange={document.onUpdate}
        open={reprocessOcrOpen}
        setOpen={setReprocessOcrOpen}
      />

      <UnlinkDocumentButton
        documentId={document.id}
        onChange={document.onUpdate}
        onChargeDeleted={document.onChargeDeleted}
        open={unlinkOpen}
        setOpen={setUnlinkOpen}
      />
      <DeleteDocumentButton
        documentId={document.id}
        onChange={document.onUpdate}
        onChargeDeleted={document.onChargeDeleted}
        open={deleteOpen}
        setOpen={setDeleteOpen}
      />

      {isOpenIssuedDocument && (
        <CloseDocumentButton
          documentId={document.id}
          couldIssueCreditInvoice={
            document.documentType === DocumentType.Invoice ||
            document.documentType === DocumentType.InvoiceReceipt
          }
          onChange={document.onUpdate}
          open={closeDocumentOpen}
          setOpen={setCloseDocumentOpen}
        />
      )}
      {canIssueOutOfDocument && (
        <PreviewDocumentModal
          documentId={document.id}
          open={issueDocumentOpen}
          setOpen={setIssueDocumentOpen}
          onIssued={document.onUpdate}
        />
      )}
    </>
  );
}
