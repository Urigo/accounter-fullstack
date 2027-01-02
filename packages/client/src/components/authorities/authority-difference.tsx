import { useState, type FormEvent, type ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import { formatTimelessDate, formatTimelessDateString } from '../../helpers/dates.js';
import { formatIls } from '../../helpers/payroll.js';
import {
  useReopenAuthorityDifference,
  useResolveAuthorityDifference,
} from '../../hooks/use-authority-records.js';
import { t } from '../../i18n/index.js';
import { cn } from '../../lib/utils.js';
import type {
  AuthorityDifference_difference$data,
  AuthorityDifference_difference$key,
} from '../../relay/__generated__/AuthorityDifference_difference.graphql.js';
import { Button } from '../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog.js';
import { Input } from '../ui/input.js';
import { Label } from '../ui/label.js';
import { Spinner } from '../ui/spinner.js';
import { Textarea } from '../ui/textarea.js';
import {
  DIFFERENCE_STATUS_CLASSES,
  DIFFERENCE_STATUS_LABELS,
  labelOf,
  RESOLUTION_KIND_HINTS,
  RESOLUTION_KINDS,
  type ResolutionKind,
} from './helpers.js';

const differenceFragment = graphql`
  fragment AuthorityDifference_difference on AuthorityDifference {
    subjectKey
    status
    difference
    reopened
    resolution {
      kind
      note
      difference
      authorityValue
      booksValue
      chargeId
      resolvedAt
    }
  }
`;

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** The id of a charge, from the id itself or from the address of its page. */
export const chargeIdIn = (text: string): string | null =>
  UUID.exec(text)?.[0].toLowerCase() ?? null;

/** The coloured name of a status. */
export function DifferenceStatusBadge({ status }: { status: string }): ReactElement {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        DIFFERENCE_STATUS_CLASSES[status] ?? DIFFERENCE_STATUS_CLASSES.NOT_COMPARED,
      )}
    >
      {labelOf(DIFFERENCE_STATUS_LABELS, status)}
    </span>
  );
}

type Props = {
  difference: AuthorityDifference_difference$key;
  accountId: string;
  /** What the difference is about, for the dialog: "the balance", "the payment of 17/03/26". */
  subject: string;
  /** Whether the person may decide; a reader only sees the status. */
  canDecide: boolean;
  /** Called after a decision was saved or taken back, to read the file again. */
  onChanged: () => void;
};

/**
 * Where an authority and the books stand on one thing: the status, by how much they differ, what
 * was decided about it, and the way to decide.
 */
export function AuthorityDifferenceCell({
  difference: differenceKey,
  accountId,
  subject,
  canDecide,
  onChanged,
}: Props): ReactElement {
  const difference = useFragment(differenceFragment, differenceKey);
  const [deciding, setDeciding] = useState(false);
  const { status, resolution } = difference;
  const decidable = status !== 'MATCH' && status !== 'NOT_COMPARED';

  return (
    <div className="flex max-w-56 flex-col items-start gap-1 whitespace-normal">
      <div className="flex flex-wrap items-center gap-2">
        <DifferenceStatusBadge status={status} />
        {decidable && difference.difference != null && (
          <bdi dir="ltr" className="text-sm tabular-nums">
            {formatIls(difference.difference)}
          </bdi>
        )}
        {canDecide && decidable && (
          <Button
            variant="outline"
            size="sm"
            className="h-6 px-2"
            onClick={() => setDeciding(true)}
          >
            {resolution ? t('Change') : t('Decide')}
          </Button>
        )}
      </div>
      {difference.reopened && (
        <p className="text-xs text-amber-800">
          {t('The amount changed after the decision, so it is open again.')}
        </p>
      )}
      {resolution && (
        <p className="text-xs text-hc-fg-2" dir="auto">
          {resolution.note}
        </p>
      )}
      {deciding && (
        <DecideDialog
          accountId={accountId}
          subject={subject}
          difference={difference}
          onClose={() => setDeciding(false)}
          onChanged={onChanged}
        />
      )}
    </div>
  );
}

/** Asks what to do about a difference, and why. Mounted is open. */
function DecideDialog({
  accountId,
  subject,
  difference,
  onClose,
  onChanged,
}: {
  accountId: string;
  subject: string;
  difference: AuthorityDifference_difference$data;
  onClose: () => void;
  onChanged: () => void;
}): ReactElement {
  const { resolution, subjectKey } = difference;
  const [kind, setKind] = useState<ResolutionKind>(
    RESOLUTION_KINDS.find(candidate => candidate === resolution?.kind) ?? 'EXPLAINED',
  );
  const [note, setNote] = useState(resolution?.note ?? '');
  const [charge, setCharge] = useState(resolution?.chargeId ?? '');
  const { fetching: saving, resolveAuthorityDifference } = useResolveAuthorityDifference();
  const { fetching: reopening, reopenAuthorityDifference } = useReopenAuthorityDifference();

  const chargeId = chargeIdIn(charge);
  const badCharge = kind === 'BOOKED' && !!charge.trim() && !chargeId;
  const canSave = !!note.trim() && !badCharge && !saving && !reopening;

  async function onSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!canSave) {
      return;
    }
    const saved = await resolveAuthorityDifference({
      accountId,
      subjectKey,
      kind,
      note: note.trim(),
      chargeId: kind === 'BOOKED' ? chargeId : null,
    });
    if (saved) {
      onChanged();
      onClose();
    }
  }

  async function reopen(): Promise<void> {
    if (await reopenAuthorityDifference(accountId, subjectKey)) {
      onChanged();
      onClose();
    }
  }

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent>
        <form onSubmit={event => void onSubmit(event)} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t('Decide about a difference')}</DialogTitle>
            <DialogDescription>
              <span dir="auto">{subject}</span>
              {difference.difference != null && (
                <>
                  {' · '}
                  <bdi dir="ltr">{formatIls(difference.difference)}</bdi>
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          {resolution && (
            <p className="rounded-md border bg-gray-50 p-3 text-sm text-hc-fg-2">
              {t('Decided on {date}, when the difference was {amount}.', {
                date: formatTimelessDate(formatTimelessDateString(new Date(resolution.resolvedAt))),
                amount: resolution.difference == null ? '—' : formatIls(resolution.difference),
              })}
            </p>
          )}

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">{t('What is it')}</legend>
            {RESOLUTION_KINDS.map(value => (
              <label
                key={value}
                className={cn(
                  'flex cursor-pointer flex-col gap-1 rounded-md border p-3 text-sm',
                  kind === value && 'border-gray-900 bg-gray-50',
                )}
              >
                <span className="flex items-center gap-3 font-medium">
                  <input
                    type="radio"
                    name="resolution-kind"
                    checked={kind === value}
                    onChange={() => setKind(value)}
                  />
                  {labelOf(DIFFERENCE_STATUS_LABELS, value)}
                </span>
                <span className="ps-7 text-hc-fg-2">{RESOLUTION_KIND_HINTS[value]}</span>
              </label>
            ))}
          </fieldset>

          {kind === 'BOOKED' && (
            <div className="flex flex-col gap-1">
              <Label htmlFor="difference-charge">{t('The charge that holds it')}</Label>
              <Input
                id="difference-charge"
                dir="ltr"
                value={charge}
                placeholder={t('The address of the charge, or its id')}
                aria-invalid={badCharge}
                onChange={event => setCharge(event.target.value)}
              />
              {badCharge && (
                <p className="text-xs text-red-700">{t('This is not the address of a charge')}</p>
              )}
            </div>
          )}

          <div className="flex flex-col gap-1">
            <Label htmlFor="difference-note">{t('Why')}</Label>
            <Textarea
              id="difference-note"
              value={note}
              rows={3}
              onChange={event => setNote(event.target.value)}
            />
            <p className="text-xs text-hc-fg-2">
              {t(
                'The decision holds for this amount. When the authority or the books move, the difference opens again.',
              )}
            </p>
          </div>

          <DialogFooter>
            {resolution && (
              <Button
                type="button"
                variant="ghost"
                className="me-auto"
                disabled={saving || reopening}
                onClick={() => void reopen()}
              >
                {reopening && <Spinner />}
                {t('Take the decision back')}
              </Button>
            )}
            <Button type="button" variant="outline" onClick={onClose}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={!canSave}>
              {saving && <Spinner />}
              {t('Save the decision')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
