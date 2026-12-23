import { useCallback, useContext, useMemo, useState, type ReactElement } from 'react';
import { CheckIcon } from 'lucide-react';
import { useGetBusinesses } from '../../../hooks/use-get-businesses.js';
import { useGetSecurityBusinesses } from '../../../hooks/use-get-security-businesses.js';
import { useUpdateTransaction } from '../../../hooks/use-update-transaction.js';
import { t } from '../../../i18n/index.js';
import { UserContext } from '../../../providers/user-provider.js';
import { FinancialEntityLink, SelectWithSearch, Tooltip } from '../../common/index.js';
import { AddBusinessPhraseDialog } from '../../common/modals/add-business-phrase-dialog.js';
import { InsertBusiness } from '../../common/modals/insert-business.js';
import { SimilarTransactionsModal } from '../../common/modals/similar-transactions-modal.js';
import { Button } from '../../ui/button.js';
import type { TransactionsTableRowType } from '../columns.js';

type Props = {
  transaction: TransactionsTableRowType;
  onChange?: () => void;
};

export function Counterparty({ transaction, onChange }: Props): ReactElement {
  const {
    id,
    counterparty,
    missingInfoSuggestions,
    id: transactionId,
    sourceDescription,
    enableEdit,
    isFee,
    chargeType,
  } = transaction;

  /**
   * A foreign-securities trade settles against the security it traded, so offering the whole
   * business directory there is noise at best and a mis-assignment at worst. The fee row is the
   * bank's and keeps the full list.
   */
  const isSecurityTrade = chargeType === 'ForeignSecuritiesCharge' && !isFee;

  const hasSuggestion = !!missingInfoSuggestions?.business && enableEdit;
  const suggestedId = hasSuggestion ? missingInfoSuggestions?.business?.id : null;

  const [similarTransactionsOpen, setSimilarTransactionsOpen] = useState(false);
  /** The counterparty just set by hand, offered its description as a new auto-match phrase. */
  const [phraseBusinessId, setPhraseBusinessId] = useState<string | null>(null);

  const { updateTransaction, fetching } = useUpdateTransaction();
  const updateBusiness = useCallback(
    async (counterpartyId: string, { offerPhrase = false }: { offerPhrase?: boolean } = {}) => {
      const updated = await updateTransaction({
        transactionId,
        fields: {
          counterpartyId,
        },
      });
      if (updated) {
        // The charge reflects its transactions' counterparty, so refresh it now rather than
        // waiting for the similar-transactions modal to close (it may never open).
        onChange?.();
      }
      if (updated && offerPhrase) {
        // The similar-transactions modal follows once the phrase dialog closes.
        setPhraseBusinessId(counterpartyId);
        return;
      }
      setSimilarTransactionsOpen(true);
    },
    [transactionId, updateTransaction, onChange],
  );

  /**
   * Approving a counterparty that was not the suggested one means the business's phrases did not
   * match this description, so offer to add it. A business created here already had the chance to
   * take the description as a phrase (`InsertBusiness`).
   */
  const approve = useCallback(
    (counterpartyId: string) =>
      updateBusiness(counterpartyId, {
        offerPhrase: counterpartyId !== suggestedId && !!sourceDescription?.trim(),
      }),
    [updateBusiness, suggestedId, sourceDescription],
  );

  const onPhraseDialogOpenChange = useCallback((open: boolean) => {
    if (!open) {
      setPhraseBusinessId(null);
      setSimilarTransactionsOpen(true);
    }
  }, []);

  // The list feeds the picker, which shows only while the transaction has no counterparty.
  const { selectableBusinesses, fetching: businessesLoading } = useGetBusinesses({
    pause: !!counterparty?.id,
  });
  const { selectableSecurityBusinesses, fetching: securitiesLoading } = useGetSecurityBusinesses({
    pause: !isSecurityTrade,
  });
  const { userContext } = useContext(UserContext);
  const foreignSecuritiesBusinessId = userContext?.context.foreignSecuritiesBusinessId ?? null;

  const selectOptions = useMemo(() => {
    if (!isSecurityTrade) {
      return selectableBusinesses;
    }
    // Plus the general foreign-securities business, for a trade whose security cannot be told.
    const generalOption = selectableBusinesses.find(
      option => option.value === foreignSecuritiesBusinessId,
    );
    return generalOption
      ? [...selectableSecurityBusinesses, generalOption]
      : selectableSecurityBusinesses;
  }, [
    isSecurityTrade,
    selectableBusinesses,
    selectableSecurityBusinesses,
    foreignSecuritiesBusinessId,
  ]);

  const [selectedBusinessId, setSelectedBusinessId] = useState<string | null>(suggestedId ?? null);

  const [search, setSearch] = useState<string | null>(sourceDescription);

  return (
    <>
      <div className="flex flex-wrap flex-col justify-center">
        {counterparty?.id ? (
          <FinancialEntityLink entity={counterparty} />
        ) : (
          <>
            <SelectWithSearch
              options={selectOptions}
              value={selectedBusinessId}
              onChange={setSelectedBusinessId}
              search={search}
              onSearchChange={setSearch}
              placeholder={t('Choose or create a business')}
              empty={search ? <InsertBusiness description={search} onAdd={updateBusiness} /> : null}
            />
            <Tooltip content={t('Approve')}>
              <Button
                variant="outline"
                size="icon"
                onClick={() => selectedBusinessId && approve(selectedBusinessId)}
                disabled={
                  fetching ||
                  businessesLoading ||
                  (isSecurityTrade && securitiesLoading) ||
                  !selectedBusinessId
                }
              >
                <CheckIcon className="size-4" />
              </Button>
            </Tooltip>
          </>
        )}
      </div>

      {phraseBusinessId && (
        <AddBusinessPhraseDialog
          businessId={phraseBusinessId}
          description={sourceDescription ?? ''}
          open
          onOpenChange={onPhraseDialogOpenChange}
        />
      )}

      <SimilarTransactionsModal
        transactionId={id}
        counterpartyId={counterparty?.id ?? selectedBusinessId}
        open={similarTransactionsOpen}
        onOpenChange={setSimilarTransactionsOpen}
        onClose={onChange}
      />
    </>
  );
}
