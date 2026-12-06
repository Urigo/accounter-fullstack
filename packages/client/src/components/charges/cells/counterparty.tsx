import { useState, type ReactElement } from 'react';
import { Layers, Plus } from 'lucide-react';
import type { NamedFinancialEntityRef } from '@/router/routes.js';
import type { ChargeType } from '../../../helpers/index.js';
import { FinancialEntityLink } from '../../common/financial-entity-link.js';
import { EditChargeModal } from '../../common/index.js';
import { Indicator } from '../../ui/indicator.js';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover.js';
import { shouldHaveCounterparty } from '../utils.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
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
};

export const Counterparty = ({
  counterparty,
  counterparties,
  type,
  isMissing,
  chargeId,
  onChange,
}: CounterpartyProps): ReactElement => {
  const isError = shouldHaveCounterparty(type) && !!isMissing;

  if (!counterparty && !isError && counterparties && counterparties.length > 1) {
    return <MultipleSecurities counterparties={counterparties} />;
  }

  if (isError && chargeId) {
    return <SetCounterpartyButton chargeId={chargeId} onChange={onChange} />;
  }

  const name = counterparty?.name ?? 'Missing';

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
}: {
  chargeId: string;
  onChange?: () => void;
}): ReactElement => {
  const [editing, setEditing] = useState(false);
  return (
    <>
      <Indicator inline size={12} color="red">
        <button
          type="button"
          onClick={event => {
            event.stopPropagation();
            setEditing(true);
          }}
          className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-dashed border-orange-300 bg-orange-50 px-2 py-0.5 text-sm font-medium text-orange-800 hover:bg-orange-100"
        >
          <Plus className="size-3.5" aria-hidden />
          Set counterparty
        </button>
      </Indicator>
      {/* Mounted only while open: a modal per row with a missing counterparty would be wasted. */}
      {editing && (
        <EditChargeModal chargeId={chargeId} close={() => setEditing(false)} onChange={onChange} />
      )}
    </>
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
        {counterparties.length} securities
      </button>
    </PopoverTrigger>
    <PopoverContent className="flex w-72 flex-col gap-2" onClick={event => event.stopPropagation()}>
      <div className="text-sm font-medium text-gray-500">Securities</div>
      <ul className="flex flex-col gap-1">
        {counterparties.map(entity => (
          <li key={entity.id}>
            <FinancialEntityLink entity={entity} />
          </li>
        ))}
      </ul>
      <div className="text-xs text-gray-500">
        No single counterparty — each trade is booked against its own security.
      </div>
    </PopoverContent>
  </Popover>
);
