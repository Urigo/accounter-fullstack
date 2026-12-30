import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { Button } from '@/components/ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { textDirection } from '../../../../helpers/text-direction.js';
import { t } from '../../../../i18n/index.js';
import { type CustomData, type FlatNode } from '../utils/types.js';

export interface NewBranchDialogRef {
  addBranch: (target: 'bank' | 'report') => void;
}

type Props = {
  setIsDirty: (dirty: boolean) => void;
  setBankTree: Dispatch<SetStateAction<FlatNode<CustomData>[]>>;
  setReportTree: Dispatch<SetStateAction<FlatNode<CustomData>[]>>;
};
export const NewBranchDialog = forwardRef<NewBranchDialogRef, Props>(function NewBranchDialog(
  { setIsDirty, setBankTree, setReportTree }: Props,
  ref,
) {
  const [newBranchDialogOpen, setNewBranchDialogOpen] = useState(false);
  const [newBranchName, setNewBranchName] = useState('');
  const [newBranchTarget, setNewBranchTarget] = useState<'bank' | 'report'>('bank');

  const handleAddBranch = useCallback((target: 'bank' | 'report') => {
    setNewBranchTarget(target);
    setNewBranchName('');
    setNewBranchDialogOpen(true);
  }, []);

  useImperativeHandle(ref, () => ({
    addBranch: handleAddBranch,
  }));

  const handleAddBranchSubmit = () => {
    if (!newBranchName.trim()) return;

    const newBranch: FlatNode<CustomData> = {
      id: `branch-${crypto.randomUUID()}`,
      parent: newBranchTarget,
      text: newBranchName.trim(),
      droppable: true,
      data: { nodeType: 'synthetic-branch', isOpen: true },
    };

    if (newBranchTarget === 'bank') {
      setBankTree(prev => [...prev, newBranch]);
    } else {
      setReportTree(prev => [...prev, newBranch]);
    }

    setIsDirty(true);
    setNewBranchDialogOpen(false);
    setNewBranchName('');
  };

  return (
    <Dialog open={newBranchDialogOpen} onOpenChange={setNewBranchDialogOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Add New Branch')}</DialogTitle>
          <DialogDescription>
            {newBranchTarget === 'bank'
              ? t('Create a new branch in the Bank panel.')
              : t('Create a new branch in the Report panel.')}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={e => {
            e.preventDefault();
            handleAddBranchSubmit();
          }}
        >
          <div className="py-4">
            <Label htmlFor="new-branch-name">{t('Branch Name')}</Label>
            <Input
              id="new-branch-name"
              dir={textDirection(newBranchName, undefined)}
              value={newBranchName}
              onChange={e => setNewBranchName(e.target.value)}
              className="mt-2"
              placeholder={t('Enter branch name...')}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setNewBranchDialogOpen(false)}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={!newBranchName.trim()}>
              {t('Create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
});
