import type { ReactElement } from 'react';
import { t } from '../../../i18n/index.js';
import { FormPanel, RecordId } from '../form-panel/index.js';
import { EditTransaction, UnlinkTransactionButton } from '../index.js';

interface Props {
  transactionID?: string;
  close: () => void;
  onChange: () => void;
}

export const EditTransactionModal = ({
  close,
  transactionID,
  onChange,
}: Props): ReactElement | null => {
  if (!transactionID) return null;
  return (
    <FormPanel
      key={transactionID}
      onClose={close}
      title={t('Edit Transaction')}
      description={<RecordId id={transactionID} />}
      actions={
        <UnlinkTransactionButton
          transactionId={transactionID}
          onChange={() => {
            onChange();
            close();
          }}
        />
      }
    >
      <EditTransaction transactionID={transactionID} onDone={close} onChange={onChange} />
    </FormPanel>
  );
};
