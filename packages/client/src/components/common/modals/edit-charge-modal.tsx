import { type ReactElement } from 'react';
import { useQuery } from 'urql';
import { ROUTES } from '@/router/routes.js';
import { EditChargeDocument } from '../../../gql/graphql.js';
import { t } from '../../../i18n/index.js';
import { AccounterSpinner } from '../../ui/accounter-spinner.js';
import { CopyToClipboardButton, EditCharge, PopUpDrawer } from '../index.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query EditCharge($chargeId: UUID!) {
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
      }
      missingInfoSuggestions {
        ... on ChargeSuggestions {
          tags {
            id
          }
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
  const [{ data: chargeData, fetching: fetchingCharge }] = useQuery({
    query: EditChargeDocument,
    variables: {
      chargeId: chargeId!,
    },
    pause: !chargeId,
  });

  const charge = chargeData?.charge;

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
      {fetchingCharge || !charge ? (
        <AccounterSpinner className="my-5 self-center" />
      ) : (
        <EditCharge charge={charge} close={close} onChange={onChange ?? (() => {})} />
      )}
    </PopUpDrawer>
  );
};
