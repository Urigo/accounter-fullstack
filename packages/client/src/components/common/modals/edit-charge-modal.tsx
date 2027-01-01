import type { ReactElement } from 'react';
import { graphql } from 'react-relay';
import { ROUTES } from '@/router/routes.js';
import { t } from '../../../i18n/index.js';
import type { EditChargeModalQuery } from '../../../relay/__generated__/EditChargeModalQuery.graphql.js';
import { useFormQuery } from '../../../relay/form-query.js';
import { FormPanel, FormPanelPlaceholder, RecordId } from '../form-panel/index.js';
import { EditCharge } from '../index.js';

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
      priorPeriodYear
    }
  }
`;

interface Props {
  chargeId?: string;
  close: () => void;
  onChange?: () => void;
}

/** Mounted while the panel is open, and anew for each charge, so every opening reads it again. */
export const EditChargeModal = ({ chargeId, close, onChange }: Props): ReactElement | null =>
  chargeId ? (
    <EditChargePanel key={chargeId} chargeId={chargeId} close={close} onChange={onChange} />
  ) : null;

function EditChargePanel({
  chargeId,
  close,
  onChange,
}: Props & { chargeId: string }): ReactElement {
  const { data, fetching } = useFormQuery<EditChargeModalQuery>(editChargeModalQuery, { chargeId });
  const charge = data?.charge;

  return (
    <FormPanel
      onClose={close}
      title={t('Edit Charge')}
      description={
        <>
          {charge?.counterparty && <bdi>{charge.counterparty.name}</bdi>}
          <RecordId
            id={chargeId}
            link={`${window.location.origin}${ROUTES.CHARGES.DETAIL(chargeId)}`}
          />
        </>
      }
    >
      {charge ? (
        <EditCharge charge={charge} close={close} onChange={onChange ?? (() => {})} />
      ) : (
        <FormPanelPlaceholder failed={!fetching} />
      )}
    </FormPanel>
  );
}
