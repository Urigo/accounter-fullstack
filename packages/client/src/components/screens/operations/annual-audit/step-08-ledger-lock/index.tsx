import { useCallback, useContext, useEffect, useState, type ReactElement } from 'react';
import { Link } from 'react-router';
import { useQuery } from 'urql';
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
import { Textarea } from '@/components/ui/textarea.js';
import { useLedgerLock } from '@/hooks/use-ledger-lock.js';
import { useLedgerUnlock } from '@/hooks/use-ledger-unlock.js';
import { UserContext } from '@/providers/user-context.js';
import {
  AdminLedgerLockDateDocument,
  LedgerLockReadinessDocument,
  type LedgerLockBlockerReason,
} from '../../../../../gql/graphql.js';
import { formatLongDate } from '../../../../../helpers/dates.js';
import type { TimelessDateString } from '../../../../../helpers/dates.js';
import { t } from '../../../../../i18n/index.js';
import { ROUTES } from '../../../../../router/routes.js';
import { BaseStepCard, type BaseStepProps, type StepStatus } from '../step-base.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query AdminLedgerLockDate($ownerId: UUID) {
    adminContext(ownerId: $ownerId) {
      id
      ledgerLock
    }
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query LedgerLockReadiness($date: TimelessDate!) {
    ledgerLockReadiness(date: $date) {
      id
      canLock
      checkedChargesCount
      blockers {
        id
        reason
        charge {
          id
          userDescription
        }
      }
    }
  }
`;

const BLOCKER_REASONS: Record<LedgerLockBlockerReason, string> = {
  NO_LEDGER: t('No ledger records'),
  STALE_LEDGER: t('Ledger differs from what the charge would generate now'),
  GENERATION_FAILED: t('Ledger fails to generate or does not balance'),
  ESTIMATE: t(
    'Still an estimate: its period has not ended, or data from the end of the period is missing',
  ),
};

/** The most charges a list in the lock dialog shows; the rest are counted. */
const MAX_LISTED_CHARGES = 50;

type ListedCharge = { id: string; userDescription?: string | null; note?: string };

function ChargeList({ charges }: { charges: ListedCharge[] }): ReactElement {
  return (
    <ul className="max-h-60 overflow-y-auto text-sm list-disc ps-5">
      {charges.slice(0, MAX_LISTED_CHARGES).map(charge => (
        <li key={charge.id}>
          <Link
            className="underline"
            to={ROUTES.CHARGES.DETAIL(charge.id)}
            target="_blank"
            rel="noopener noreferrer"
          >
            {charge.userDescription?.trim() || t('Charge {id}', { id: charge.id })}
          </Link>
          {charge.note ? <span className="text-muted-foreground"> · {charge.note}</span> : null}
        </li>
      ))}
      {charges.length > MAX_LISTED_CHARGES && (
        <li className="list-none text-muted-foreground">
          {t('and {count} more', { count: charges.length - MAX_LISTED_CHARGES })}
        </li>
      )}
    </ul>
  );
}

interface Step08Props extends BaseStepProps {
  year: number;
  adminBusinessId?: string;
}

export function Step08LedgerLock(props: Step08Props): ReactElement {
  const [status, setStatus] = useState<StepStatus>('pending');
  const [open, setOpen] = useState(false);
  const [reopenOpen, setReopenOpen] = useState(false);
  const { fetching: lockingLedger, ledgerLock } = useLedgerLock();
  const { fetching: unlockingLedger, ledgerUnlock } = useLedgerUnlock();
  const { refreshUserContext } = useContext(UserContext);

  const { adminBusinessId, id, onStatusChange, year } = props;
  const ledgerLockDate = `${year}-12-31` as TimelessDateString;
  const [reopenDate, setReopenDate] = useState<string>(`${year - 1}-12-31`);
  const [reason, setReason] = useState('');
  const [overrideReason, setOverrideReason] = useState('');

  const [{ data, fetching }, refetchLedgerLockDate] = useQuery({
    query: AdminLedgerLockDateDocument,
    variables: {
      ownerId: adminBusinessId,
    },
  });

  // The server makes the same check when it locks; this one is for showing what stands in the way.
  // It generates the ledger of every charge of the year, so it runs only while the dialog is open.
  const [{ data: readinessData, fetching: checking, error: readinessError }] = useQuery({
    query: LedgerLockReadinessDocument,
    variables: { date: ledgerLockDate },
    pause: !open,
    requestPolicy: 'network-only',
  });
  const readiness = open && !checking ? readinessData?.ledgerLockReadiness : undefined;
  const blockers = readiness?.blockers ?? [];

  // Take the lock date from the fresh query, not the user context loaded at login
  const currentLockDate = data?.adminContext?.ledgerLock ?? null;

  // Report status changes to parent
  useEffect(() => onStatusChange?.(id, status), [status, onStatusChange, id]);

  // update status
  useEffect(() => {
    if (fetching || lockingLedger || unlockingLedger) {
      setStatus('loading');
    } else if (!data) {
      setStatus('blocked');
    } else if (!currentLockDate || currentLockDate < ledgerLockDate) {
      setStatus('pending');
    } else {
      setStatus('completed');
    }
  }, [data, fetching, ledgerLockDate, lockingLedger, unlockingLedger, currentLockDate]);

  const onLockChanged = useCallback(() => {
    refetchLedgerLockDate({ requestPolicy: 'network-only' });
    // other screens read the lock date from the user context
    refreshUserContext?.();
  }, [refetchLedgerLockDate, refreshUserContext]);

  const onLedgerLockClicked = useCallback(async () => {
    const locked = await ledgerLock({
      date: ledgerLockDate,
      overrideReason: overrideReason.trim() || undefined,
    });
    if (locked) {
      setOpen(false);
      setOverrideReason('');
    }
    onLockChanged();
  }, [ledgerLockDate, ledgerLock, onLockChanged, overrideReason]);

  const onReopenConfirmed = useCallback(async () => {
    const reopened = await ledgerUnlock({
      date: reopenDate as TimelessDateString,
      reason: reason.trim(),
    });
    if (reopened) {
      setReopenOpen(false);
      setReason('');
      onLockChanged();
    }
  }, [ledgerUnlock, reopenDate, reason, onLockChanged]);

  const isLocked = !!currentLockDate && currentLockDate >= ledgerLockDate;

  return (
    <>
      <BaseStepCard
        {...props}
        status={status}
        actions={[
          {
            label: t('Lock Ledger'),
            onClick: () => setOpen(true),
            disabled: isLocked || fetching,
          },
          {
            label: t('Reopen Ledger'),
            onClick: () => setReopenOpen(true),
            disabled: !currentLockDate || fetching,
          },
        ]}
      />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t('Lock ledger until {date}', { date: formatLongDate(new Date(ledgerLockDate)) })}
            </DialogTitle>
            <DialogDescription>
              {checking
                ? t('Checking the charges dated up to {date}…', { date: ledgerLockDate })
                : !readiness || readinessError
                  ? t(
                      'The check failed, so the ledger cannot be locked from here. Close and try again.',
                    )
                  : blockers.length > 0
                    ? t(
                        '{count} charges are not ready to be locked. Regenerate or fix them, then lock.',
                        { count: blockers.length },
                      )
                    : t(
                        'All {count} charges dated up to {date} have their ledger as it would be generated now. Locking cannot be undone for the records it locks.',
                        { count: readiness.checkedChargesCount, date: ledgerLockDate },
                      )}
            </DialogDescription>
          </DialogHeader>
          {blockers.length > 0 && (
            <div className="flex flex-col gap-3">
              <ChargeList
                charges={blockers.map(({ charge, reason: why }) => ({
                  ...charge,
                  note: BLOCKER_REASONS[why],
                }))}
              />
              <div className="flex flex-col gap-1">
                <Label htmlFor="lock-override-reason">
                  {t('To lock anyway, write why. The reason and the charges are logged.')}
                </Label>
                <Textarea
                  id="lock-override-reason"
                  value={overrideReason}
                  onChange={e => setOverrideReason(e.target.value)}
                  placeholder={t('Reason to lock anyway')}
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t('Cancel')}
            </Button>
            <Button
              onClick={onLedgerLockClicked}
              disabled={
                !readiness || lockingLedger || (blockers.length > 0 && !overrideReason.trim())
              }
            >
              {blockers.length > 0 ? t('Lock anyway') : t('Lock')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={reopenOpen} onOpenChange={setReopenOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('Reopen ledger')}</DialogTitle>
            <DialogDescription>
              {t(
                'The ledger is locked until {date}. Move the lock date back to post new entries, such as audit adjustments, in the reopened period. Records that were already locked stay locked. This action is logged.',
                { date: String(currentLockDate) },
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <Label htmlFor="reopen-date">{t('New lock date')}</Label>
              <Input
                id="reopen-date"
                type="date"
                value={reopenDate}
                onChange={e => setReopenDate(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="reopen-reason">{t('Reason')}</Label>
              <Textarea
                id="reopen-reason"
                value={reason}
                onChange={e => setReason(e.target.value)}
                placeholder={t('e.g. posting auditor adjustments')}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReopenOpen(false)}>
              {t('Cancel')}
            </Button>
            <Button
              onClick={onReopenConfirmed}
              disabled={
                !reason.trim() ||
                !reopenDate ||
                unlockingLedger ||
                (!!currentLockDate && reopenDate >= currentLockDate)
              }
            >
              {t('Reopen')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
