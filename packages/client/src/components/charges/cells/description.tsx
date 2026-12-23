import { useCallback, useMemo, type ReactElement } from 'react';
import { t } from '../../../i18n/index.js';
import { useOfferSimilarCharges } from '../../../providers/follow-ups.js';
import { ConfirmMiniButton } from '../../common/index.js';
import { Indicator } from '../../ui/indicator.js';
import { useChargeHooks } from '../charge-hooks.js';
import type { SavedCharge } from '../charges-table.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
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
  /** After a save, with the charge the mutation handed back (see `ChargeRow.onSaved`). */
  onChange: (saved?: SavedCharge) => void;
};

export const Description = ({
  chargeId,
  value,
  isMissing,
  suggestedDescription,
  onChange,
}: DescriptionProps): ReactElement => {
  const offerSimilarCharges = useOfferSimilarCharges();
  const { useUpdateCharge } = useChargeHooks();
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
        onChange(updated);
        // Offered as a follow-up, not a dialog: it need not be decided on the spot.
        void offerSimilarCharges({
          chargeId,
          description: value,
          summary: t('Description: {value}', { value }),
        });
      }
    },
    [chargeId, updateCharge, onChange, offerSimilarCharges],
  );

  const cellText = useMemo(() => {
    if (value && value !== '') {
      return value;
    }
    if (suggestedDescription) {
      return suggestedDescription;
    }
    return t('Missing');
  }, [value, suggestedDescription]);

  const hasAlternative = useMemo(
    () => isMissing && !!suggestedDescription?.length,
    [isMissing, suggestedDescription],
  );

  return (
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
  );
};
