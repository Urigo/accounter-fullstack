import type { ReactNode } from 'react';
import { ROUTES } from '@/router/routes.js';
import { t } from '../../../i18n/index.js';
import { FormPanel, RecordId } from '../form-panel/index.js';
import { InsertDocument } from '../index.js';

interface Props {
  chargeId?: string;
  close: () => void;
  onChange?: () => void;
}

export const InsertDocumentModal = ({
  chargeId,
  close,
  onChange = (): void => {},
}: Props): ReactNode => {
  if (!chargeId) {
    return null;
  }

  return (
    <FormPanel
      onClose={close}
      title={t('Add document')}
      description={
        <>
          {t('To charge')}
          <RecordId
            id={chargeId}
            link={`${window.location.origin}${ROUTES.CHARGES.DETAIL(chargeId)}`}
          />
        </>
      }
    >
      <InsertDocument chargeId={chargeId} closeModal={close} onChange={onChange} />
    </FormPanel>
  );
};
