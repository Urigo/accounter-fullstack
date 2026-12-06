import { useCallback, useState, type ReactElement } from 'react';
import { cn } from '@/lib/utils.js';
import { useUpdateCharge } from '../../../hooks/use-update-charge.js';
import { ConfirmMiniButton, SimilarChargesByIdModal } from '../../common/index.js';
import { Indicator } from '../../ui/indicator.js';
import type { SavedCharge } from '../charges-table.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment ChargesTableTagsFields on Charge {
    id
    tags {
      id
      name
      namePath
    }
    validationData {
      missingInfo
    }
  }
`;

export type TagsProps = {
  chargeId: string;
  tags: { id: string; name: string; namePath?: string[] }[];
  suggestedTags: { id: string; name: string; namePath?: string[] }[];
  isMissing?: boolean;
  /** Called once the tags were saved, with the charge as the mutation handed it back. */
  onChange: (saved?: SavedCharge) => void;
};

export const Tags = ({
  chargeId,
  tags: originalTags,
  suggestedTags,
  isMissing,
  onChange,
}: TagsProps): ReactElement => {
  const { updateCharge, fetching } = useUpdateCharge();

  const [similarChargesOpen, setSimilarChargesOpen] = useState(false);
  // The tags the similar-charges follow-up compares against, captured when they were applied.
  // Reading them off the props instead would make the criteria vanish the moment `onChange` below
  // refreshes the row (the suggestion is gone once accepted), closing the dialog immediately.
  const [appliedTagIds, setAppliedTagIds] = useState<{ id: string }[] | undefined>(undefined);

  const hasAlternative = isMissing && !!suggestedTags?.length;

  const tags = originalTags?.length ? originalTags : hasAlternative ? suggestedTags : [];

  const updateTag = useCallback(
    async (tags?: Array<{ id: string }>) => {
      const appliedTags = tags?.map(t => ({ id: t.id }));
      const updated = await updateCharge({
        chargeId,
        fields: { tags: appliedTags },
      });
      if (!updated) {
        return;
      }
      // Refresh the row on the mutation itself. Hanging it off the follow-up dialog's close made
      // the update invisible whenever that dialog resolved without closing.
      onChange(updated);
      setAppliedTagIds(appliedTags);
      setSimilarChargesOpen(true);
    },
    [chargeId, updateCharge, onChange],
  );

  return (
    <>
      <Indicator inline size={12} disabled={!isMissing} color="red">
        {/* Pills that wrap side by side rather than a stacked list: a row is as tall as its
            tallest cell, and one tag with its parent path took four lines. The path is in the
            pill's tooltip. */}
        {tags.length > 0 ? (
          <ul className="flex flex-wrap gap-1">
            {tags.map(t => (
              <li
                key={t.id}
                title={t.namePath?.length ? [...t.namePath, t.name].join(' > ') : undefined}
                className={cn(
                  'max-w-48 truncate rounded-full border px-2.5 py-0.5 text-sm font-medium whitespace-nowrap text-gray-900',
                  hasAlternative
                    ? 'border-dashed border-yellow-500 bg-yellow-100'
                    : 'border-gray-200 bg-gray-100',
                )}
              >
                {t.name}
              </li>
            ))}
          </ul>
        ) : (
          <span className="block min-h-6 min-w-12" />
        )}
      </Indicator>
      {hasAlternative && (
        <ConfirmMiniButton
          onClick={(event): void => {
            event.stopPropagation();
            updateTag(suggestedTags);
          }}
          disabled={fetching}
        />
      )}

      <SimilarChargesByIdModal
        chargeId={chargeId}
        tagIds={appliedTagIds}
        open={similarChargesOpen}
        onOpenChange={setSimilarChargesOpen}
      />
    </>
  );
};
