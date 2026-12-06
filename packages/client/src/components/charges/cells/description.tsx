import { useCallback, useMemo, useState, type ReactElement } from 'react';
import { useUpdateCharge } from '../../../hooks/use-update-charge.js';
import { ConfirmMiniButton, SimilarChargesByIdModal } from '../../common/index.js';
import { Indicator } from '../../ui/indicator.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment ChargesTableDescriptionFields on Charge {
    id
    userDescription
    validationData {
      missingInfo
    }
  }
`;

export type DescriptionProps = {
  chargeId: string;
  value?: string;
  isMissing?: boolean;
  suggestedDescription?: string;
  onChange: () => void;
};

export const Description = ({
  chargeId,
  value,
  isMissing,
  suggestedDescription,
  onChange,
}: DescriptionProps): ReactElement => {
  const [similarChargesOpen, setSimilarChargesOpen] = useState(false);
  // The description the similar-charges follow-up compares against, captured when it was applied.
  // Reading it off the props instead would make the criteria vanish the moment `onChange` below
  // refreshes the row (the suggestion is gone once accepted), closing the dialog immediately.
  const [appliedDescription, setAppliedDescription] = useState<string | undefined>(undefined);
  const { updateCharge, fetching } = useUpdateCharge();

  const updateUserDescription = useCallback(
    async (value?: string) => {
      if (value !== undefined) {
        const updated = await updateCharge({
          chargeId,
          fields: { userDescription: value },
        });
        if (!updated) {
          return;
        }
        // Refresh the row on the mutation itself. Hanging it off the follow-up dialog's close made
        // the update invisible whenever that dialog resolved without closing.
        onChange();
        setAppliedDescription(value);
        setSimilarChargesOpen(true);
      }
    },
    [chargeId, updateCharge, onChange],
  );

  const cellText = useMemo(() => {
    if (value && value !== '') {
      return value;
    }
    if (suggestedDescription) {
      return suggestedDescription;
    }
    return 'Missing';
  }, [value, suggestedDescription]);

  const hasAlternative = useMemo(
    () => isMissing && !!suggestedDescription?.length,
    [isMissing, suggestedDescription],
  );

  return (
    <>
      <div className="flex min-w-32 flex-wrap whitespace-normal wrap-anywhere">
        <Indicator inline size={12} disabled={!isMissing} color="red">
          {/* A suggestion looks like a suggested tag (`tags.tsx`): dashed, light yellow. */}
          <p
            className={
              hasAlternative
                ? 'rounded-lg border border-dashed border-yellow-500 bg-yellow-100 px-2 py-0.5 text-gray-900'
                : undefined
            }
          >
            {cellText}
          </p>
        </Indicator>
        {hasAlternative && (
          <ConfirmMiniButton
            onClick={(event): void => {
              event.stopPropagation();
              updateUserDescription(suggestedDescription);
            }}
            disabled={fetching}
          />
        )}
      </div>

      <SimilarChargesByIdModal
        chargeId={chargeId}
        description={appliedDescription}
        open={similarChargesOpen}
        onOpenChange={setSimilarChargesOpen}
      />
    </>
  );
};
