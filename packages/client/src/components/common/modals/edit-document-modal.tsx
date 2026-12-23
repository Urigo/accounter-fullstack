import type { ReactElement } from 'react';
import { t } from '../../../i18n/index.js';
import { FormPanel, RecordId } from '../form-panel/index.js';
import { DeleteDocumentButton, EditDocument, UnlinkDocumentButton } from '../index.js';

interface Props {
  documentId?: string;
  onDone: () => void;
  onChange: () => void;
  /** Called when removing the document emptied its charge and the server deleted the charge too. */
  onChargeDeleted?: (chargeId: string) => void;
}

export const EditDocumentModal = ({
  onDone,
  onChange,
  onChargeDeleted,
  documentId,
}: Props): ReactElement | null => {
  if (!documentId) return null;
  return (
    <FormPanel
      key={documentId}
      size="xl"
      onClose={onDone}
      title={t('Edit Document')}
      description={<RecordId id={documentId} />}
      actions={
        <>
          <UnlinkDocumentButton
            documentId={documentId}
            onChange={onChange}
            onDone={onDone}
            onChargeDeleted={onChargeDeleted}
          />
          <DeleteDocumentButton
            documentId={documentId}
            onChange={onChange}
            onDone={onDone}
            onChargeDeleted={onChargeDeleted}
          />
        </>
      }
    >
      <EditDocument documentId={documentId} onDone={onDone} onChange={onChange} />
    </FormPanel>
  );
};
