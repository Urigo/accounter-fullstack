import { useState, type ReactElement } from 'react';
import { Edit } from 'lucide-react';
import { EditMiscExpenseFieldsFragmentDoc } from '../../../gql/graphql.js';
import type { FragmentType } from '../../../gql/index.js';
import { t } from '../../../i18n/index.js';
import { Button } from '../../ui/button.js';
import { Dialog, DialogContent, DialogTrigger } from '../../ui/dialog.js';
import { EditMiscExpense, Tooltip } from '../index.js';

interface Props {
  data: FragmentType<typeof EditMiscExpenseFieldsFragmentDoc>;
  onDone?: () => void;
}

export const EditMiscExpenseModal = ({ onDone, data }: Props): ReactElement => {
  const [dialogOpen, setDialogOpen] = useState(false);

  function onEditDone(): void {
    setDialogOpen(false);
    onDone?.();
  }
  return (
    <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
      <Tooltip content={t('Edit Misc Expense')}>
        <DialogTrigger asChild>
          <Button variant="ghost" size="icon" className="size-7.5">
            <Edit className="size-5" />
          </Button>
        </DialogTrigger>
      </Tooltip>
      <DialogContent className="sm:max-w-[425px]">
        <EditMiscExpense onDone={onEditDone} data={data} />
      </DialogContent>
    </Dialog>
  );
};
