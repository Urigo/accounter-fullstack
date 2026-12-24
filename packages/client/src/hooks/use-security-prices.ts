import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseSecurityPricesDeleteSecurityPriceMutation } from '../relay/__generated__/UseSecurityPricesDeleteSecurityPriceMutation.graphql.js';
import type { UseSecurityPricesUpsertSecurityPriceMutation } from '../relay/__generated__/UseSecurityPricesUpsertSecurityPriceMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const upsertSecurityPriceMutation: MutationNode<UseSecurityPricesUpsertSecurityPriceMutation> = graphql`
  mutation UseSecurityPricesUpsertSecurityPriceMutation(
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

const deleteSecurityPriceMutation: MutationNode<UseSecurityPricesDeleteSecurityPriceMutation> = graphql`
  mutation UseSecurityPricesDeleteSecurityPriceMutation($businessId: UUID!, $date: TimelessDate!) {
    deleteSecurityPrice(businessId: $businessId, date: $date) {
      id
    }
  }
`;

type UseSecurityPrices = {
  fetching: boolean;
  upsertSecurityPrice: (
    variables: UseSecurityPricesUpsertSecurityPriceMutation['variables'],
  ) => Promise<string | void>;
  deleteSecurityPrice: (
    variables: UseSecurityPricesDeleteSecurityPriceMutation['variables'],
  ) => Promise<string | void>;
};

const NOTIFICATION_ID = 'securityPrice';

/** Sets or removes a security's market price on a date (its year-end price, for fair value) */
export const useSecurityPrices = (): UseSecurityPrices => {
  const { fetching: upserting, execute: upsertSecurityPrice } = useApiMutation({
    mutation: upsertSecurityPriceMutation,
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
    mutation: deleteSecurityPriceMutation,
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
