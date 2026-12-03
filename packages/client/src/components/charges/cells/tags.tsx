import { useCallback, useState, type ReactElement } from 'react';
import { useUpdateCharge } from '../../../hooks/use-update-charge.js';
import { ConfirmMiniButton, ListCapsule, SimilarChargesByIdModal } from '../../common/index.js';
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
        <ListCapsule
          items={tags.map(t => (
            <div key={t.id} className="flex items-center gap-4">
              {/* `break-words`, not `wrap-anywhere`: wrap tag names only between words.
                  `wrap-anywhere` lets the column shrink to one character, splitting words apart. */}
              <div className="break-words">
                {t.namePath && (
                  <div className="text-xs opacity-65">{`${t.namePath.join(' > ')} >`}</div>
                )}
                <div className="text-sm">{t.name}</div>
              </div>
            </div>
          ))}
          extraClassName={hasAlternative ? 'bg-yellow-400' : undefined}
        />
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
