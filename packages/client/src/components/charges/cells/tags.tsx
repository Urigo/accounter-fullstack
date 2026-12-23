import { useCallback, type ReactElement } from 'react';
import { cn } from '@/lib/utils.js';
import { t } from '../../../i18n/index.js';
import { useOfferSimilarCharges } from '../../../providers/follow-ups.js';
import { ConfirmMiniButton } from '../../common/index.js';
import { Indicator } from '../../ui/indicator.js';
import { useChargeHooks } from '../charge-hooks.js';
import type { SavedCharge } from '../charges-table.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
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
  const { useUpdateCharge } = useChargeHooks();
  const { updateCharge, fetching } = useUpdateCharge();

  const offerSimilarCharges = useOfferSimilarCharges();

  const hasAlternative = isMissing && !!suggestedTags?.length;

  const tags = originalTags?.length ? originalTags : hasAlternative ? suggestedTags : [];

  const updateTag = useCallback(
    async (tags?: Array<{ id: string; name: string }>) => {
      const appliedTags = tags?.map(t => ({ id: t.id }));
      const updated = await updateCharge({
        chargeId,
        fields: { tags: appliedTags },
      });
      if (!updated) {
        return;
      }
      onChange(updated);
      // Offered as a follow-up, not a dialog: it need not be decided on the spot.
      void offerSimilarCharges({
        chargeId,
        tagIds: appliedTags,
        summary: t('Tags: {tags}', { tags: tags?.map(tag => tag.name).join(', ') ?? '' }),
      });
    },
    [chargeId, updateCharge, onChange, offerSimilarCharges],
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
    </>
  );
};
