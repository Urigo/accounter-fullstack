import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { useAssignChargeToDeposit } from '../../hooks/use-assign-charge-to-deposit.js';
import { t } from '../../i18n/index.js';
import type { DepositReassignDialogQuery } from '../../relay/__generated__/DepositReassignDialogQuery.graphql.js';
import { useSectionQuery } from '../../relay/section-query.js';
import { Button } from '../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../ui/dialog.js';
import { Label } from '../ui/label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.js';

const query = graphql`
  query DepositReassignDialogQuery {
    allDeposits {
      id
      name
      currency
      isOpen
    }
  }
`;

type Props = {
  depositId: string;
  chargeId: string;
  refetch?: () => void;
};

export function DepositReassignDialog({ depositId, chargeId, refetch }: Props): ReactElement {
  const [reassignDialogOpen, setReassignDialogOpen] = useState(false);
  const [targetDepositId, setTargetDepositId] = useState<string | undefined>(undefined);

  const [{ data: allDepositsData }] = useSectionQuery<DepositReassignDialogQuery>(
    query,
    {},
    { pause: !reassignDialogOpen },
  );

  const { assigning, assignChargeToDeposit } = useAssignChargeToDeposit();

  const openDeposits = useMemo(
    () => (allDepositsData?.allDeposits ?? []).filter(d => d.isOpen && d.id !== depositId),
    [allDepositsData?.allDeposits, depositId],
  );

  const handleReassign = useCallback(async () => {
    if (!targetDepositId) return;
    await assignChargeToDeposit({
      chargeId,
      depositId: targetDepositId,
    });
    setReassignDialogOpen(false);
    setTargetDepositId(undefined);
    refetch?.();
  }, [assignChargeToDeposit, targetDepositId, refetch, chargeId]);

  // on open, reset target deposit
  useEffect(() => {
    if (reassignDialogOpen) {
      setTargetDepositId(undefined);
    }
  }, [reassignDialogOpen]);

  return (
    <Dialog open={reassignDialogOpen} onOpenChange={setReassignDialogOpen}>
      <DialogTrigger>
        <Button variant="ghost" size="sm">
          {t('Reassign')}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Reassign Transaction')}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="target-deposit-select">{t('Target Deposit')}</Label>
            <Select value={targetDepositId} onValueChange={val => setTargetDepositId(val)}>
              <SelectTrigger className="min-w-[220px]">
                <SelectValue
                  id="target-deposit-select"
                  placeholder={openDeposits.length ? t('Select deposit') : t('No open deposits')}
                />
              </SelectTrigger>
              <SelectContent>
                {openDeposits.map(d => (
                  <SelectItem key={d.id} value={d.id}>
                    {d.name}
                    {d.currency ? ` (${d.currency})` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button
            variant="secondary"
            disabled={!targetDepositId || assigning}
            onClick={handleReassign}
          >
            {assigning ? t('Reassigning…') : t('Reassign')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
