import { type ReactElement } from 'react';
import { Unlink } from 'lucide-react';
import { EMPTY_UUID } from '../../../helpers/index.js';
import { useUpdateTransaction } from '../../../hooks/use-update-transaction.js';
import { t } from '../../../i18n/index.js';
import { Button } from '../../ui/button.js';
import { ConfirmationModal } from '../index.js';

interface Props {
  transactionId: string;
  /** Called after the transaction was detached, so the (now transaction-less) charge can reload. */
  onChange?: () => void;
}

export function UnlinkTransactionButton({ transactionId, onChange }: Props): ReactElement {
  const { updateTransaction } = useUpdateTransaction();

  async function onUnlink(): Promise<void> {
    const unlinked = await updateTransaction({
      transactionId,
      fields: { chargeId: EMPTY_UUID },
    });
    // Only report the change once the transaction actually moved off the charge — the hook returns
    // nothing on failure, and hosts use this to close the editor and reload.
    if (unlinked) {
      onChange?.();
    }
  }

  return (
    <ConfirmationModal
      onConfirm={onUnlink}
      title={t('Are you sure you want to unlink this transaction from the charge?')}
    >
      <Button
        variant="ghost"
        size="icon"
        className="size-7.5"
        aria-label={t('Unlink transaction')}
        title={t('Unlink transaction')}
      >
        <Unlink className="size-5" />
      </Button>
    </ConfirmationModal>
  );
}
