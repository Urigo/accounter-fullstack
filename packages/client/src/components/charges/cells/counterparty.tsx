import { useCallback, useState, type ReactElement } from 'react';
import { Layers, Plus } from 'lucide-react';
import type { NamedFinancialEntityRef } from '@/router/routes.js';
import type { ChargeType } from '../../../helpers/index.js';
import { t } from '../../../i18n/index.js';
import { FinancialEntityLink } from '../../common/financial-entity-link.js';
import { ConfirmMiniButton, EditChargeModal } from '../../common/index.js';
import { Indicator } from '../../ui/indicator.js';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover.js';
import { useChargeHooks } from '../charge-hooks.js';
import { useBookAsGeneralFees } from '../general-fees-suggestion-button.js';
import { shouldHaveCounterparty } from '../utils.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment ChargesTableCounterpartyFields on Charge {
    id
    __typename
    counterparty {
      __typename
      name
      id
    }
    ... on ForeignSecuritiesCharge {
      counterparties {
        __typename
        id
        name
      }
    }
    validationData {
      missingInfo
    }
  }
`;

export type CounterpartyProps = {
  counterparty: NamedFinancialEntityRef | undefined;
  /**
   * The charge's main-counterparty candidates, where the server reports them. More than one, with
   * no single counterparty, means a charge spanning several securities.
   */
  counterparties?: NamedFinancialEntityRef[];
  type: ChargeType;
  isMissing?: boolean;
  /** With it, a missing counterparty is a button that opens the charge's edit dialog. */
  chargeId?: string;
  /** Called after the edit dialog saved the charge. */
  onChange?: () => void;
  /** A counterparty for the charge's transactions that have none, shown while it is missing. */
  suggestion?: CounterpartySuggestion;
  /**
   * The general fees tax category, for a charge made only of fee transactions. Such a charge has
   * no counterparty to set: the cell offers to book it on this tax category instead.
   */
  generalFees?: GeneralFeesTaxCategory;
};

export type GeneralFeesTaxCategory = { id: string; name: string };

export type CounterpartySuggestion = {
  counterparty: NamedFinancialEntityRef;
  /** The transactions the suggestion is for: accepting it sets their counterparty. */
  transactionIds: string[];
};

export const Counterparty = ({
  counterparty,
  counterparties,
  type,
  isMissing,
  chargeId,
  onChange,
  suggestion,
  generalFees,
}: CounterpartyProps): ReactElement => {
  const isError = shouldHaveCounterparty(type) && !!isMissing;

  if (!counterparty && !isError && counterparties && counterparties.length > 1) {
    return <MultipleSecurities counterparties={counterparties} />;
  }

  if (isError && chargeId) {
    return (
      <SetCounterpartyButton
        chargeId={chargeId}
        onChange={onChange}
        suggestion={suggestion}
        generalFees={generalFees}
      />
    );
  }

  const name = counterparty?.name ?? t('Missing');

  return (
    // `wrap-anywhere`: counterparty names (security identifiers above all) can be one long
    // unbroken token; without it the cell's min-content width pushes the table past the pane.
    // `min-w-28` keeps the column from being squeezed to a few letters per line when the table
    // is tight — ordinary names then still wrap at spaces, only an unbroken token breaks inside.
    <div className="min-w-28 whitespace-normal wrap-anywhere">
      <Indicator inline size={12} disabled={!isError} color="red">
        {!isError && counterparty && <FinancialEntityLink entity={counterparty} />}
        {isError && name}
      </Indicator>
    </div>
  );
};

const SetCounterpartyButton = ({
  chargeId,
  onChange,
  suggestion,
  generalFees,
}: {
  chargeId: string;
  onChange?: () => void;
  suggestion?: CounterpartySuggestion;
  generalFees?: GeneralFeesTaxCategory;
}): ReactElement => {
  const [editing, setEditing] = useState(false);
  const suggestionClassName =
    'max-w-48 truncate rounded-full border border-dashed border-yellow-500 bg-yellow-100 px-2.5 py-0.5 text-sm font-medium whitespace-nowrap text-gray-900 hover:bg-yellow-200';

  return (
    <>
      <div className="flex items-center">
        <Indicator inline size={12} color="red">
          {generalFees ? (
            // Fees alone have no counterparty: asking for one would lead nowhere.
            <button
              type="button"
              title={t('Only fee transactions, so no counterparty. Click to edit the charge')}
              onClick={event => {
                event.stopPropagation();
                setEditing(true);
              }}
              className={suggestionClassName}
            >
              {t('Fees only')}
            </button>
          ) : suggestion ? (
            // Like a suggested tag (`tags.tsx`). It opens the edit dialog, to pick another one.
            <button
              type="button"
              title={t('Suggested: {name}. Click to choose another', {
                name: suggestion.counterparty.name,
              })}
              onClick={event => {
                event.stopPropagation();
                setEditing(true);
              }}
              className={suggestionClassName}
            >
              {suggestion.counterparty.name}
            </button>
          ) : (
            <button
              type="button"
              onClick={event => {
                event.stopPropagation();
                setEditing(true);
              }}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-dashed border-orange-300 bg-orange-50 px-2 py-0.5 text-sm font-medium text-orange-800 hover:bg-orange-100"
            >
              <Plus className="size-3.5" aria-hidden />
              {t('Set counterparty')}
            </button>
          )}
        </Indicator>
        {generalFees && (
          <BookAsGeneralFeesButton
            chargeId={chargeId}
            taxCategory={generalFees}
            onChange={onChange}
          />
        )}
        {!generalFees && suggestion && (
          <AcceptSuggestionButton suggestion={suggestion} onChange={onChange} />
        )}
      </div>
      {/* Mounted only while open: a modal per row with a missing counterparty would be wasted. */}
      {editing && (
        <EditChargeModal chargeId={chargeId} close={() => setEditing(false)} onChange={onChange} />
      )}
    </>
  );
};

/** Books a charge of fees alone on the general fees tax category, and regenerates its ledger. */
const BookAsGeneralFeesButton = ({
  chargeId,
  taxCategory,
  onChange,
}: {
  chargeId: string;
  taxCategory: GeneralFeesTaxCategory;
  onChange?: () => void;
}): ReactElement => {
  const { apply, fetching } = useBookAsGeneralFees({ chargeId, taxCategory, onDone: onChange });
  return (
    <ConfirmMiniButton
      aria-label={t('Book as {name}', { name: taxCategory.name })}
      title={t('Book as {name}', { name: taxCategory.name })}
      onClick={event => {
        event.stopPropagation();
        void apply();
      }}
      disabled={fetching}
    />
  );
};

/** Sets the suggested counterparty on the transactions that have none. */
const AcceptSuggestionButton = ({
  suggestion,
  onChange,
}: {
  suggestion: CounterpartySuggestion;
  onChange?: () => void;
}): ReactElement => {
  const { useUpdateTransactions } = useChargeHooks();
  const { updateTransactions, fetching } = useUpdateTransactions();
  const accept = useCallback(async () => {
    const updated = await updateTransactions({
      transactionIds: suggestion.transactionIds,
      fields: { counterpartyId: suggestion.counterparty.id },
    });
    if (updated) {
      onChange?.();
    }
  }, [suggestion, updateTransactions, onChange]);
  return (
    <ConfirmMiniButton
      aria-label={t('Set {name} as the counterparty', { name: suggestion.counterparty.name })}
      onClick={event => {
        event.stopPropagation();
        void accept();
      }}
      disabled={fetching}
    />
  );
};

const MultipleSecurities = ({
  counterparties,
}: {
  counterparties: NamedFinancialEntityRef[];
}): ReactElement => (
  <Popover>
    <PopoverTrigger asChild>
      <button
        type="button"
        onClick={event => event.stopPropagation()}
        className="inline-flex items-center gap-1 font-semibold text-gray-700 hover:underline"
      >
        <Layers className="size-4" />
        {t('{count} securities', { count: counterparties.length })}
      </button>
    </PopoverTrigger>
    <PopoverContent className="flex w-72 flex-col gap-2" onClick={event => event.stopPropagation()}>
      <div className="text-sm font-medium text-gray-500">{t('Securities')}</div>
      <ul className="flex flex-col gap-1">
        {counterparties.map(entity => (
          <li key={entity.id}>
            <FinancialEntityLink entity={entity} />
          </li>
        ))}
      </ul>
      <div className="text-xs text-gray-500">
        {t('No single counterparty — each trade is booked against its own security.')}
      </div>
    </PopoverContent>
  </Popover>
);
