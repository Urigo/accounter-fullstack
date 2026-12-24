import { useId, useState, type ReactElement } from 'react';
import { Button } from '@/components/ui/button.js';
import { Label } from '@/components/ui/label.js';
import { DiscussionKind } from '../../../gql/graphql.js';
import type { StartDiscussionInput } from '../../../gql/schema-types.js';
import { t, tc } from '../../../i18n/index.js';
import { DiscussionDraftForm } from './discussion-draft-form.js';
import type { DiscussionItemOption } from './discussion-items.js';

type Props = {
  /** The business of the charge: whose members `@` offers to mention. */
  businessId: string;
  /** What the discussion can be on. The first is the default; the charge comes first. */
  items: readonly DiscussionItemOption[];
  /**
   * The key of the item to start on, when the section was opened on one (from the counter on its
   * row): picked when it changes, and the picker stays free after that.
   */
  preferredItemKey?: string | null;
  /**
   * Leaves out the item picker: the discussion is on the first of `items`, the one the composer
   * was opened for (the dialog of one document or transaction).
   */
  fixedItem?: boolean;
  /** Starts the discussion. Resolves to whether it was started: the text is cleared then. */
  onStart: (input: StartDiscussionInput) => Promise<boolean>;
};

const KINDS = [
  { kind: DiscussionKind.Note, label: t('Note'), hint: t('Explains a decision or gives context') },
  {
    kind: DiscussionKind.Issue,
    label: tc('discussion', 'Issue'),
    hint: t('A question or work that needs an answer'),
  },
] as const;

/**
 * Starts a discussion on the charge, or on one of its documents or transactions (W1, W2): the
 * item, whether it is a note or an issue, and the first message.
 */
export function DiscussionComposer({
  businessId,
  items,
  preferredItemKey = null,
  fixedItem = false,
  onStart,
}: Props): ReactElement {
  const itemId = useId();
  const [itemKey, setItemKey] = useState<string>(preferredItemKey ?? items[0]?.key ?? '');
  const [kind, setKind] = useState<DiscussionKind>(DiscussionKind.Note);
  // Set while rendering, so the form renders once with the item the section was opened on.
  const [lastPreferred, setLastPreferred] = useState(preferredItemKey);
  if (lastPreferred !== preferredItemKey) {
    setLastPreferred(preferredItemKey);
    if (preferredItemKey) {
      setItemKey(preferredItemKey);
    }
  }

  // A document or transaction that left the charge while it was picked falls back to the charge.
  const selected = items.find(option => option.key === itemKey) ?? items[0];

  return (
    <DiscussionDraftForm
      businessId={businessId}
      label={t('New discussion')}
      placeholder={t('Write a note, or ask a question…')}
      submitLabel={kind === DiscussionKind.Issue ? t('Open issue') : t('Add note')}
      dataAttribute="data-discussion-composer"
      onSubmit={content =>
        selected ? onStart({ item: selected.item, kind, content }) : Promise.resolve(false)
      }
    >
      <div className="flex flex-wrap items-center gap-3">
        {!fixedItem && (
          <div className="flex items-center gap-2">
            <Label htmlFor={itemId} className="text-xs text-muted-foreground">
              {t('On')}
            </Label>
            <select
              id={itemId}
              value={selected?.key ?? ''}
              onChange={event => setItemKey(event.target.value)}
              className="h-8 max-w-72 rounded-md border border-gray-200 bg-transparent px-2 text-sm shadow-xs outline-none focus-visible:border-gray-950 focus-visible:ring-[3px] focus-visible:ring-gray-950/50 "
              data-composer-item
            >
              {items.map(option => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        )}
        <div role="group" aria-label={t('Kind')} className="flex items-center gap-1">
          {KINDS.map(option => (
            <Button
              key={option.kind}
              type="button"
              size="sm"
              variant={kind === option.kind ? 'default' : 'outline'}
              aria-pressed={kind === option.kind}
              title={option.hint}
              onClick={() => setKind(option.kind)}
              data-composer-kind={option.kind}
            >
              {option.label}
            </Button>
          ))}
        </div>
      </div>
    </DiscussionDraftForm>
  );
}
