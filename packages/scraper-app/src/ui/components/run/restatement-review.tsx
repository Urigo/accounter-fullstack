import { useId, useState, type ReactElement } from 'react';
import type { RestatementEntry, RestatementKind } from '../../../shared/ws-protocol.js';
import { shortId } from '../../lib/format.js';
import { Button, Checkbox } from '../accounter.js';
import { ChangedFields } from './changed-rows.js';

/**
 * The bank restated data Accounter already has, and the task waits. Every entry is set to update;
 * the user can untick any. Nothing is written until the answer, and what is skipped comes back
 * with the next run.
 */
export function RestatementReview({
  restatements,
  kind = 'transactions',
  businessName,
  onSubmit,
}: {
  restatements: readonly RestatementEntry[];
  kind?: RestatementKind;
  /** Whose data it is, when the source uploads to several businesses. */
  businessName?: string;
  onSubmit: (updateIds: string[]) => void;
}): ReactElement {
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  // Between the answer and the server's next state, which removes this section.
  const [submitting, setSubmitting] = useState(false);
  const formId = useId();
  const prices = kind === 'security-prices';
  const updateIds = restatements.map(r => r.id).filter(id => !skipped.has(id));

  function submit(ids: string[]) {
    setSubmitting(true);
    onSubmit(ids);
  }

  function setUpdate(id: string, update: boolean) {
    setSkipped(previous => {
      const next = new Set(previous);
      if (update) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <section
      aria-label={prices ? 'Rewritten price histories' : 'Restated transactions'}
      className="space-y-3 text-sm"
    >
      <p className="text-hc-fg-2">
        {prices
          ? 'The bank rewrote the price history of the securities below, as it does after a split. Updating replaces the stored history with the bank’s.'
          : 'The bank now sends the transactions below with other values than Accounter has.'}{' '}
        {businessName && (
          <>
            They belong to <strong className="font-semibold text-hc-fg">{businessName}</strong>
            .{' '}
          </>
        )}
        Untick what should stay as it is: the next run offers it again.
      </p>
      <ul className="divide-y divide-hc-line-subtle rounded-hc-md border border-hc-line-subtle">
        {restatements.map(({ id, title, note, changedFields }, index) => {
          const checkboxId = `${formId}-${index}`;
          return (
            <li key={id} className="flex gap-3 p-3">
              <Checkbox
                id={checkboxId}
                className="mt-0.5"
                checked={!skipped.has(id)}
                disabled={submitting}
                onCheckedChange={checked => setUpdate(id, checked === true)}
              />
              <div className="min-w-0 flex-1 space-y-1.5">
                <label htmlFor={checkboxId} className="block cursor-pointer font-medium">
                  <span className="sr-only">Update </span>
                  {title ?? `Transaction ${shortId(id)}`}
                </label>
                {note && <p className="text-hc-fg-2">{note}</p>}
                <ChangedFields fields={changedFields} kind={kind} />
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={submitting} onClick={() => submit(updateIds)}>
          {submitting ? 'Applying…' : `Update ${updateIds.length} of ${restatements.length}`}
        </Button>
        <Button size="sm" variant="outline" disabled={submitting} onClick={() => submit([])}>
          Skip all
        </Button>
      </div>
    </section>
  );
}
