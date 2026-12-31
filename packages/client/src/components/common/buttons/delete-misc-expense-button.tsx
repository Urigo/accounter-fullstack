import type { ReactElement } from 'react';
import { Trash } from 'lucide-react';
import { toast } from 'sonner';
import { useDeleteMiscExpense } from '../../../hooks/use-delete-misc-expense.js';
import { t } from '../../../i18n/index.js';
import { Button } from '../../ui/button.js';
import { ConfirmationModal } from '../index.js';

interface Props {
  miscExpenseId: string;
  onChange?: () => void;
}

export function DeleteMiscExpenseButton({ miscExpenseId, onChange }: Props): ReactElement {
  const { deleteMiscExpense } = useDeleteMiscExpense();

  async function onDelete(): Promise<void> {
    try {
      await deleteMiscExpense({
        id: miscExpenseId,
      });
      onChange?.();
    } catch (error) {
      console.error(`Failed to delete misc expense: ${error}`);
      toast.error(t('Error'), {
        description: t('Failed to delete misc expense'),
      });
    }
  }

  return (
    <ConfirmationModal
      onConfirm={onDelete}
      title={t('Are you sure you want to delete this expense?')}
    >
      <Button className="size-7.5 text-red-500" variant="ghost">
        <Trash className="size-5" />
      </Button>
    </ConfirmationModal>
  );
}
