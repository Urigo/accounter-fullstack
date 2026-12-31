import type { ReactElement } from 'react';
import { Landmark } from 'lucide-react';
import { ChargeType } from '../../gql/graphql.js';
import { useRegenerateLedgerRecords } from '../../hooks/use-regenerate-ledger-records.js';
import { useUpdateCharge } from '../../hooks/use-update-charge.js';
import { t } from '../../i18n/index.js';
import { Button } from '../ui/button.js';

type Props = {
  chargeId: string;
  /** The general fees tax category of the admin context, as the server suggested it */
  taxCategory: { id: string; name: string };
  /** Called once the charge was changed, so it can be refetched */
  onDone?: () => void;
};

/**
 * The fix for a charge made only of fee transactions: make it a COMMON charge on the general fees
 * tax category, which needs no counterparty or documents, and regenerate its ledger.
 */
export function useBookAsGeneralFees({ chargeId, taxCategory, onDone }: Props): {
  apply: () => Promise<void>;
  fetching: boolean;
} {
  const { updateCharge, fetching: updating } = useUpdateCharge();
  const { regenerateLedgerRecords, fetching: regenerating } = useRegenerateLedgerRecords();

  async function apply() {
    const updated = await updateCharge({
      chargeId,
      fields: { type: ChargeType.Common, defaultTaxCategoryID: taxCategory.id },
    });
    if (!updated) {
      // the hook already reported the error; nothing changed
      return;
    }
    // the charge changed even if the ledger fails to regenerate, so refetch it either way
    await regenerateLedgerRecords([chargeId]);
    onDone?.();
  }

  return { apply, fetching: updating || regenerating };
}

/** The one-click fix of `useBookAsGeneralFees`, as a button that names the tax category. */
export function GeneralFeesSuggestionButton(props: Props): ReactElement {
  const { apply, fetching } = useBookAsGeneralFees(props);
  const { taxCategory } = props;

  return (
    <Button
      size="sm"
      variant="outline"
      disabled={fetching}
      onClick={event => {
        event.stopPropagation();
        void apply();
      }}
    >
      <Landmark className="size-4" aria-hidden="true" />
      {t('Book as {name}', { name: taxCategory.name })}
    </Button>
  );
}
