import { useCallback, useEffect, useRef, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card.js';
import { useSetAnnualAuditStepStatus } from '@/hooks/use-set-annual-audit-step-status.js';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard.js';
import { AnnualAuditStepStatus } from '../../../../gql/graphql.js';
import { t } from '../../../../i18n/index.js';
import { Button } from '../../../ui/button.js';
import { Label } from '../../../ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../ui/select.js';
import { Textarea } from '../../../ui/textarea.js';
import { type StepStatus } from './step-base.js';

export function gqlStatusToStepStatus(status: AnnualAuditStepStatus): StepStatus {
  switch (status) {
    case AnnualAuditStepStatus.Completed:
      return 'completed';
    case AnnualAuditStepStatus.InProgress:
      return 'in-progress';
    case AnnualAuditStepStatus.Blocked:
      return 'blocked';
    default:
      return 'pending';
  }
}

/** The status as it reads on screen: the enum value in words */
const STATUS_LABELS: Record<string, string> = {
  PENDING: t('PENDING'),
  IN_PROGRESS: t('IN PROGRESS'),
  COMPLETED: t('COMPLETED'),
};

const APPROVABLE_STATUSES: AnnualAuditStepStatus[] = [
  AnnualAuditStepStatus.Pending,
  AnnualAuditStepStatus.InProgress,
  AnnualAuditStepStatus.Completed,
];

export function ApprovalControl({
  ownerId,
  stepId,
  year,
  initialStatus,
  initialNotes,
  onSaved,
  completionBlockedReason,
  completionNote,
}: {
  ownerId: string;
  stepId: string;
  year: number;
  initialStatus?: AnnualAuditStepStatus;
  initialNotes?: string | null;
  /** After a save. The caller reads the statuses again: they are what the step card shows */
  onSaved: (status: StepStatus) => void;
  /** set while the step may not be marked as done: COMPLETED cannot be chosen, and this says why */
  completionBlockedReason?: string | null;
  /**
   * What an approval as COMPLETED accepts although the step itself does not count it as done: it
   * is shown, and added to the saved notes unless they already say it
   */
  completionNote?: string | null;
}) {
  const [selectedStatus, setSelectedStatus] = useState<AnnualAuditStepStatus>(
    initialStatus ?? AnnualAuditStepStatus.Pending,
  );
  const [notes, setNotes] = useState(initialNotes ?? '');
  // What is stored: the props, or this control's own last save if the parent does not reload them
  const [saved, setSaved] = useState({
    status: initialStatus ?? AnnualAuditStepStatus.Pending,
    notes: initialNotes ?? '',
  });
  const { fetching, setStepStatus } = useSetAnnualAuditStepStatus();
  useUnsavedChangesGuard(
    selectedStatus !== saved.status || notes !== saved.notes,
    t('You have an unsaved accountant approval. Discard it and leave?'),
  );

  // The statuses are read again after each save, here or in another step. What was stored before
  // tells a field nobody touched, which follows the new value, from one with an unsaved change,
  // which stays as it was typed.
  const storedRef = useRef(saved);

  useEffect(() => {
    const status = initialStatus ?? AnnualAuditStepStatus.Pending;
    const before = storedRef.current.status;
    storedRef.current = { ...storedRef.current, status };
    setSelectedStatus(current => (current === before ? status : current));
    setSaved(current => ({ ...current, status }));
  }, [initialStatus]);

  useEffect(() => {
    const stored = initialNotes ?? '';
    const before = storedRef.current.notes;
    storedRef.current = { ...storedRef.current, notes: stored };
    setNotes(current => (current === before ? stored : current));
    setSaved(current => ({ ...current, notes: stored }));
  }, [initialNotes]);

  const handleSave = useCallback(async () => {
    const savedNotes =
      completionNote &&
      selectedStatus === AnnualAuditStepStatus.Completed &&
      !notes.includes(completionNote)
        ? [notes.trim(), completionNote].filter(Boolean).join('\n')
        : notes;
    const result = await setStepStatus({
      input: { ownerId, year, status: selectedStatus, notes: savedNotes || null, stepId },
    });
    if (result) {
      storedRef.current = { status: selectedStatus, notes: savedNotes };
      // the completion note is shown as saved, unless the notes were edited during the save
      setNotes(current => (current === notes ? savedNotes : current));
      setSaved(storedRef.current);
      onSaved(gqlStatusToStepStatus(result.status));
    }
  }, [setStepStatus, ownerId, year, selectedStatus, notes, stepId, onSaved, completionNote]);

  return (
    <Card className="mt-3 ps-4">
      <CardHeader className="pb-2 pt-3 px-3">
        <div className="w-4" />
        <CardTitle className="text-lg">{t('Accountant Approval')}</CardTitle>
      </CardHeader>
      <CardContent className="px-3 pb-3 pt-0 space-y-4">
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">{t('Status')}</Label>
          <Select
            value={selectedStatus}
            onValueChange={v => setSelectedStatus(v as AnnualAuditStepStatus)}
          >
            <SelectTrigger className="h-8 w-48 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {APPROVABLE_STATUSES.map(s => (
                <SelectItem
                  key={s}
                  value={s}
                  className="text-xs"
                  disabled={!!completionBlockedReason && s === AnnualAuditStepStatus.Completed}
                >
                  {STATUS_LABELS[s] ?? s.replace('_', ' ')}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {completionBlockedReason && (
            <p className="text-xs text-red-500" data-testid="completion-blocked-reason">
              {completionBlockedReason}
            </p>
          )}
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">{t('Notes (optional)')}</Label>
          <Textarea
            value={notes}
            onChange={e => setNotes(e.target.value)}
            rows={2}
            className="text-xs"
            placeholder={t('Add any review notes…')}
          />
          {completionNote && selectedStatus === AnnualAuditStepStatus.Completed && (
            <p className="text-xs text-orange-700" data-testid="completion-note">
              {t('Saved with the approval: {note}', { note: completionNote })}
            </p>
          )}
        </div>
        <Button
          size="sm"
          className="w-fit"
          disabled={
            fetching ||
            (!!completionBlockedReason && selectedStatus === AnnualAuditStepStatus.Completed)
          }
          onClick={handleSave}
        >
          {fetching ? t('Saving…') : t('Save Approval')}
        </Button>
      </CardContent>
    </Card>
  );
}
