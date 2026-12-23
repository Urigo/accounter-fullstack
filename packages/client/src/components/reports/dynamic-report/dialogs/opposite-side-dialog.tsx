import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useMemo,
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
import { Label } from '@/components/ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select.js';
import { t } from '../../../../i18n/index.js';
import { oppositeSideTargets, setOppositeSide } from '../utils/sign-split.js';
import type { BalanceSide, CustomData, FlatNode } from '../utils/types.js';

export interface OppositeSideDialogRef {
  editOppositeSide: (branchId: string) => void;
}

type Props = {
  reportTree: FlatNode<CustomData>[];
  setReportTree: Dispatch<SetStateAction<FlatNode<CustomData>[]>>;
  setIsDirty: (dirty: boolean) => void;
};

const NONE = 'none';

/**
 * Sets a branch's rule for the accounts under it whose balance is on the other side: suppliers
 * with a debit balance shown under advances to suppliers, customers with a credit balance under
 * advances from customers. Only the presentation follows the rule; each account stays placed where
 * it is.
 */
export const OppositeSideDialog = forwardRef<OppositeSideDialogRef, Props>(
  function OppositeSideDialog({ reportTree, setReportTree, setIsDirty }: Props, ref) {
    const [branchId, setBranchId] = useState<string | null>(null);
    const [side, setSide] = useState<BalanceSide | typeof NONE>(NONE);
    const [targetId, setTargetId] = useState<string>('');

    const branch = useMemo(
      () => (branchId ? reportTree.find(node => node.id === branchId) : undefined),
      [reportTree, branchId],
    );
    const targets = useMemo(
      () => (branchId ? oppositeSideTargets(reportTree, branchId) : []),
      [reportTree, branchId],
    );

    const editOppositeSide = useCallback(
      (id: string) => {
        const rule = reportTree.find(node => node.id === id)?.data.oppositeSide;
        setBranchId(id);
        setSide(rule?.side ?? NONE);
        setTargetId(rule?.branchId ?? '');
      },
      [reportTree],
    );

    useImperativeHandle(ref, () => ({ editOppositeSide }), [editOppositeSide]);

    const close = () => setBranchId(null);
    const hasTarget = targets.some(target => target.id === targetId);
    const canSave = side === NONE || hasTarget;

    const handleSubmit = () => {
      if (!branchId || !canSave) return;
      const rule = side === NONE ? null : { side, branchId: targetId };
      setReportTree(tree => setOppositeSide(tree, branchId, rule));
      setIsDirty(true);
      close();
    };

    return (
      <Dialog open={!!branch} onOpenChange={open => !open && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t('Accounts on the other side of {branch}', { branch: branch?.text ?? '' })}
            </DialogTitle>
            <DialogDescription>
              {t(
                'Show the accounts under this branch whose balance is on the other side under another branch, as audited statements split suppliers paid ahead from the suppliers owed. Each account stays placed here; the report shows it, and sums it, under the other branch while its balance is on that side.',
              )}
            </DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={event => {
              event.preventDefault();
              handleSubmit();
            }}
          >
            <div className="grid gap-2">
              <Label htmlFor="opposite-side-side">{t('Accounts with')}</Label>
              <Select value={side} onValueChange={value => setSide(value as typeof side)}>
                <SelectTrigger id="opposite-side-side">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t('No split: every account stays here')}</SelectItem>
                  <SelectItem value="debit">{t('A debit balance')}</SelectItem>
                  <SelectItem value="credit">{t('A credit balance')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {side !== NONE && (
              <div className="grid gap-2">
                <Label htmlFor="opposite-side-target">{t('Are shown under')}</Label>
                <Select value={hasTarget ? targetId : ''} onValueChange={setTargetId}>
                  <SelectTrigger id="opposite-side-target">
                    <SelectValue placeholder={t('Choose a branch')} />
                  </SelectTrigger>
                  <SelectContent>
                    {targets.map(target => (
                      <SelectItem key={target.id} value={target.id}>
                        {target.text}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {targets.length === 0 && (
                  <p className="text-xs text-muted-foreground">
                    {t('Add the branch for the other side to the report first.')}
                  </p>
                )}
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close}>
                {t('Cancel')}
              </Button>
              <Button type="submit" disabled={!canSave}>
                {t('Save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    );
  },
);
