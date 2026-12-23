import {
  DeleteSecurityPriceDocument,
  UpsertSecurityPriceDocument,
  type DeleteSecurityPriceMutationVariables,
  type UpsertSecurityPriceMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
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

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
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

/** Sets or removes a security's market price on a date (its year-end price, for fair value) */
export const useSecurityPrices = (): UseSecurityPrices => {
  const { fetching: upserting, execute: upsertSecurityPrice } = useApiMutation({
    document: UpsertSecurityPriceDocument,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.businessId}-${variables.date}`,
    loadingMessage: t('Saving security price'),
    errorMessage: t('Error saving security price'),
    select: data => data.upsertSecurityPrice.id,
    successToast: {
      description: t(
        'Security price saved. Regenerate the year-end securities fair value charge of that year to book the change.',
      ),
    },
  });
  const { fetching: deleting, execute: deleteSecurityPrice } = useApiMutation({
    document: DeleteSecurityPriceDocument,
    notificationId: variables => `${NOTIFICATION_ID}-${variables.businessId}-${variables.date}`,
    loadingMessage: t('Removing security price'),
    errorMessage: t('Error removing security price'),
    select: data => data.deleteSecurityPrice.id,
    successToast: {
      description: t(
        'Security price removed. Regenerate the year-end securities fair value charge of that year to book the change.',
      ),
    },
  });

  return {
    fetching: upserting || deleting,
    upsertSecurityPrice,
    deleteSecurityPrice,
  };
};
