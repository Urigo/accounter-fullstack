import type { ReactElement } from 'react';
import { graphql } from 'react-relay';
import { ROUTES } from '@/router/routes.js';
import { t } from '../../../i18n/index.js';
import type { EditChargeModalQuery } from '../../../relay/__generated__/EditChargeModalQuery.graphql.js';
import { useFormQuery } from '../../../relay/form-query.js';
import { AccounterSpinner } from '../../ui/accounter-spinner.js';
import { CopyToClipboardButton, EditCharge, PopUpDrawer } from '../index.js';

/**
 * Objects the tables read too (tags, suggestions) are selected with the fields those read: the
 * answer goes into the store they share, and one they do not know yet must not arrive half filled.
 */
const editChargeModalQuery = graphql`
  query EditChargeModalQuery($chargeId: UUID!) {
    charge(chargeId: $chargeId) {
      id
      __typename
      counterparty {
        id
        name
      }
      owner {
        id
        name
      }
      property
      decreasedVAT
      isInvoicePaymentDifferentCurrency
      userDescription
      taxCategory {
        id
        name
      }
      tags {
        id
        name
        namePath
      }
      missingInfoSuggestions {
        description
        tags {
          id
          name
          namePath
        }
      }
      optionalVAT
      optionalDocuments
      ... on BusinessTripCharge {
        businessTrip {
          id
          name
        }
      }
      yearsOfRelevance {
        year
        amount
      }
    }
  }
`;

interface Props {
  chargeId?: string;
  close: () => void;
  onChange?: () => void;
}

export const EditChargeModal = ({ chargeId, close, onChange }: Props): ReactElement | null => {
  if (!chargeId) {
    return null;
  }

  return (
    <PopUpDrawer
      modalSize="fit-content"
      position="bottom"
      title={
        <div className="flex flex-row mx-3 pt-3 sm:text-1xl gap-10">
          <h1 className="sm:text-2xl font-small text-gray-900">{t('Edit Charge:')}</h1>
          <div className="flex flex-row gap-2">
            {t('ID:')} {chargeId}
            <CopyToClipboardButton
              isLink
              content={`${window.location.origin}${ROUTES.CHARGES.DETAIL(chargeId)}`}
            />
          </div>
        </div>
      }
      opened={!!chargeId}
      onClose={close}
    >
      <EditChargeContent chargeId={chargeId} close={close} onChange={onChange} />
    </PopUpDrawer>
  );
};

/** Mounted while the drawer is open, so every opening reads the charge again. */
function EditChargeContent({
  chargeId,
  close,
  onChange,
}: Props & { chargeId: string }): ReactElement {
  const { data } = useFormQuery<EditChargeModalQuery>(editChargeModalQuery, { chargeId });
  const charge = data?.charge;

  return charge ? (
    <EditCharge charge={charge} close={close} onChange={onChange ?? (() => {})} />
  ) : (
    <AccounterSpinner className="my-5 self-center" />
  );
}
