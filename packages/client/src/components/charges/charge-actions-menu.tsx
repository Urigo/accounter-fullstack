import { lazy, Suspense, useCallback, useState, type ReactElement } from 'react';
import {
  ArrowDownWideNarrow,
  Calculator,
  Edit,
  FilePlus2,
  Link,
  ListPlus,
  MessageSquarePlus,
  MoreVertical,
  PackageMinus,
  Trash,
} from 'lucide-react';
import type { ChargeType } from '@/helpers/index.js';
import { ROUTES } from '@/router/routes.js';
import { writeToClipboard } from '../../helpers/index.js';
import { t } from '../../i18n/index.js';
import { DepreciationDisposalModal } from '../common/depreciation/depreciation-disposal-modal.js';
import { Depreciation } from '../common/depreciation/index.js';
import {
  DeleteChargeButton,
  EditChargeModal,
  InsertDocumentModal,
  InsertMiscExpense,
  PreviewDocumentModal,
  UploadDocumentsModal,
  UploadPayrollFile,
} from '../common/index.js';
import { PopUpModal } from '../common/modals/modal.js';
import { Button } from '../ui/button.js';
import { Dialog, DialogContent } from '../ui/dialog.js';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu.js';
import { StartChargeDiscussionDialog } from './discussions/start-charge-discussion-dialog.js';

// Loaded when opened: the payroll screens' code stays out of the charges screens' chunks.
const FinalizeRunDialog = lazy(() =>
  import('../payroll/payroll-run/finalize-dialog.js').then(m => ({
    default: m.FinalizeRunDialog,
  })),
);

interface ChargeActionsMenuProps {
  chargeId: string;
  chargeType: ChargeType;
  onChange?: () => void;
  /**
   * Called after the charge was successfully deleted. Hosts that list charges should use it to drop
   * the charge from their list — falling back to `onChange` would refetch a charge that no longer
   * exists.
   */
  onDelete?: () => void;
  isIncome: boolean;
}

export function ChargeActionsMenu({
  chargeId,
  chargeType,
  onChange,
  onDelete,
  isIncome,
}: ChargeActionsMenuProps): ReactElement {
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [depreciationOpened, setDepreciationOpened] = useState(false);
  const closeDepreciation = useCallback((): void => setDepreciationOpened(false), []);
  const [disposalOpened, setDisposalOpened] = useState(false);
  const [miscExpensesOpened, setMiscExpensesOpened] = useState(false);
  const [uploadSalariesOpened, setUploadSalariesOpened] = useState(false);
  const closeUploadSalaries = useCallback((): void => setUploadSalariesOpened(false), []);
  const [fillFromRunOpened, setFillFromRunOpened] = useState(false);
  const [previewIssueDocument, setPreviewIssueDocument] = useState(false);
  const [editingCharge, setEditingCharge] = useState(false);
  const [insertingDocument, setInsertingDocument] = useState(false);
  const [startingDiscussion, setStartingDiscussion] = useState(false);
  const closeStartDiscussion = useCallback((): void => setStartingDiscussion(false), []);
  const discussionStarted = useCallback((): void => onChange?.(), [onChange]);

  const [uploadDocumentsOpen, setUploadDocumentsOpen] = useState(false);

  const onCopyLink = useCallback((): void => {
    void writeToClipboard(`${window.location.origin}${ROUTES.CHARGES.DETAIL(chargeId)}`);
  }, [chargeId]);

  const handleDeleted = useCallback((): void => {
    if (onDelete) {
      // The charge is gone — let the host remove it rather than refetch it.
      onDelete();
      return;
    }
    onChange?.();
  }, [onChange, onDelete]);

  return (
    <>
      {/* Non-modal: a modal menu sets `pointer-events: none` on <body>, and the edit / insert-document
          drawers (vaul) mount while it is still set. Their Radix layer saves that value and puts it
          back on close, which leaves the whole page unclickable. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label={t('Charge actions')}
            onClick={event => event.stopPropagation()}
          >
            <MoreVertical className="size-4" />
          </Button>
        </DropdownMenuTrigger>

        <DropdownMenuContent
          align="start"
          className="w-50"
          onClick={event => event.stopPropagation()}
        >
          <DropdownMenuLabel variant="section">{t('Charge')}</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => setEditingCharge(true)}>
            <Edit className="size-4" />
            {t('Edit Charge')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onCopyLink}>
            <Link className="size-4" />
            {t('Copy Charge Link')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setStartingDiscussion(true)}>
            <MessageSquarePlus className="size-4" />
            {t('Start Discussion')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setConfirmDeleteOpen(true)}>
            <Trash className="size-4" />
            {t('Delete Charge')}
          </DropdownMenuItem>

          <DropdownMenuSeparator />

          <DropdownMenuLabel variant="section">{t('Documents')}</DropdownMenuLabel>

          <DropdownMenuItem onSelect={() => setInsertingDocument(true)}>
            <ListPlus className="size-4" />
            {t('Insert Document')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setUploadDocumentsOpen(true)}>
            <FilePlus2 className="size-4" />
            {t('Upload Documents')}
          </DropdownMenuItem>
          {isIncome && (
            <DropdownMenuItem onSelect={() => setPreviewIssueDocument(true)}>
              <ListPlus className="size-4" />
              {t('Issue Document')}
            </DropdownMenuItem>
          )}

          <DropdownMenuSeparator />

          <DropdownMenuLabel variant="section">{t('Misc Expenses')}</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => setMiscExpensesOpened(true)}>
            <ListPlus className="size-4" />
            {t('Add expense')}
          </DropdownMenuItem>
          {chargeType === 'CommonCharge' && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel variant="section">{t('Depreciation')}</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => setDepreciationOpened(true)}>
                <ArrowDownWideNarrow className="size-4" />
                {t('Depreciation')}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setDisposalOpened(true)}>
                <PackageMinus className="size-4" />
                {t('Record asset disposal / refund')}
              </DropdownMenuItem>
            </>
          )}
          {chargeType === 'SalaryCharge' && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel variant="section">{t('Salaries')}</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => setFillFromRunOpened(true)}>
                <Calculator className="size-4" />
                {t('Fill from payroll run')}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => setUploadSalariesOpened(true)}
                className="text-gray-500"
              >
                <FilePlus2 className="size-4" />
                {t('Import from file (legacy)')}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <DeleteChargeButton
        chargeId={chargeId}
        open={confirmDeleteOpen}
        setOpen={setConfirmDeleteOpen}
        onDeleted={handleDeleted}
        onFailed={onChange}
      />
      <PopUpModal
        modalSize="xl"
        opened={depreciationOpened}
        onClose={closeDepreciation}
        title={t('Depreciation')}
        withCloseButton
        onClick={event => event.stopPropagation()}
      >
        <Depreciation
          chargeId={chargeId}
          onChange={() => {
            closeDepreciation();
            onChange?.();
          }}
        />
      </PopUpModal>
      {disposalOpened && (
        <DepreciationDisposalModal
          opened={disposalOpened}
          close={() => setDisposalOpened(false)}
          onDone={onChange}
          chargeId={chargeId}
        />
      )}
      <Dialog open={miscExpensesOpened} onOpenChange={setMiscExpensesOpened}>
        <DialogContent className="sm:max-w-[425px]" onClick={event => event.stopPropagation()}>
          <InsertMiscExpense
            onDone={() => {
              setMiscExpensesOpened(false);
              onChange?.();
            }}
            chargeId={chargeId}
          />
        </DialogContent>
      </Dialog>
      {fillFromRunOpened && (
        <Suspense fallback={null}>
          <FinalizeRunDialog
            open={fillFromRunOpened}
            onOpenChange={setFillFromRunOpened}
            chargeId={chargeId}
            onFinalized={onChange}
          />
        </Suspense>
      )}
      <PopUpModal
        opened={uploadSalariesOpened}
        onClose={closeUploadSalaries}
        title={t('Import payroll file (legacy)')}
        withCloseButton
        onClick={event => event.stopPropagation()}
      >
        <UploadPayrollFile
          onDone={() => {
            closeUploadSalaries();
            onChange?.();
          }}
          chargeId={chargeId}
        />
      </PopUpModal>
      <UploadDocumentsModal
        open={uploadDocumentsOpen}
        onOpenChange={setUploadDocumentsOpen}
        onChange={onChange}
        chargeId={chargeId}
      />
      <PreviewDocumentModal
        chargeId={chargeId}
        open={previewIssueDocument}
        setOpen={setPreviewIssueDocument}
        onIssued={() => onChange?.()}
      />
      <EditChargeModal
        chargeId={editingCharge ? chargeId : undefined}
        close={() => setEditingCharge(false)}
        onChange={onChange}
      />
      <StartChargeDiscussionDialog
        chargeId={startingDiscussion ? chargeId : null}
        onClose={closeStartDiscussion}
        onStarted={discussionStarted}
      />
      <InsertDocumentModal
        chargeId={insertingDocument ? chargeId : undefined}
        onChange={onChange}
        close={() => setInsertingDocument(false)}
      />
    </>
  );
}
