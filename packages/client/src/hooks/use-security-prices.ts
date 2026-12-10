import {
  DeleteSecurityPriceDocument,
  UpsertSecurityPriceDocument,
  type DeleteSecurityPriceMutationVariables,
  type UpsertSecurityPriceMutationVariables,
} from '../gql/graphql.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation UpsertSecurityPrice(
    $businessId: UUID!
    $date: TimelessDate!
    $price: Float!
    $currency: Currency!
  ) {
    upsertSecurityPrice(businessId: $businessId, date: $date, price: $price, currency: $currency) {
      id
    }
  }
`;

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation DeleteSecurityPrice($businessId: UUID!, $date: TimelessDate!) {
    deleteSecurityPrice(businessId: $businessId, date: $date) {
      id
    }
  }
`;

type UseSecurityPrices = {
  fetching: boolean;
  upsertSecurityPrice: (variables: UpsertSecurityPriceMutationVariables) => Promise<string | void>;
  deleteSecurityPrice: (variables: DeleteSecurityPriceMutationVariables) => Promise<string | void>;
};

const NOTIFICATION_ID = 'securityPrice';
const REGENERATE_HINT =
  'Regenerate the year-end securities fair value charge of that year to book the change.';

/** Sets or removes a security's market price on a date (its year-end price, for fair value) */
export const useSecurityPrices = (): UseSecurityPrices => {
  const { fetching: upserting, execute: upsertSecurityPrice } = useApiMutation({
    document: UpsertSecurityPriceDocument,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.businessId}-${variables.date}`,
    loadingMessage: 'Saving security price',
    errorMessage: 'Error saving security price',
    select: data => data.upsertSecurityPrice.id,
    successToast: { description: `Security price saved. ${REGENERATE_HINT}` },
  });
  const { fetching: deleting, execute: deleteSecurityPrice } = useApiMutation({
    document: DeleteSecurityPriceDocument,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.businessId}-${variables.date}`,
    loadingMessage: 'Removing security price',
    errorMessage: 'Error removing security price',
    select: data => data.deleteSecurityPrice.id,
    successToast: { description: `Security price removed. ${REGENERATE_HINT}` },
  });

  return {
    fetching: upserting || deleting,
    upsertSecurityPrice,
    deleteSecurityPrice,
  };
};
