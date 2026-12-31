import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseSetSecuritiesYearEndPricesMutation } from '../relay/__generated__/UseSetSecuritiesYearEndPricesMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseSetSecuritiesYearEndPricesMutation> = graphql`
  mutation UseSetSecuritiesYearEndPricesMutation(
    $year: Int!
    $prices: [SecurityYearEndPriceInput!]!
  ) {
    setSecuritiesYearEndPrices(year: $year, prices: $prices) {
      year
    }
  }
`;

type UseSetSecuritiesYearEndPrices = {
  fetching: boolean;
  /** The year saved, or nothing when saving failed (the hook already reported it) */
  setSecuritiesYearEndPrices: (
    variables: UseSetSecuritiesYearEndPricesMutation['variables'],
  ) => Promise<number | void>;
};

/** Sets or removes the 31/12 prices of several securities at once, all or none */
export const useSetSecuritiesYearEndPrices = (): UseSetSecuritiesYearEndPrices => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: variables => `securitiesYearEndPrices-${variables.year}`,
    loadingMessage: t('Saving year-end prices'),
    errorMessage: t('Error saving year-end prices'),
    select: data => data.setSecuritiesYearEndPrices.year,
    successToast: (_, variables) => ({
      description: t(
        'Year-end prices saved. Regenerate the {year} securities fair value charge to book them.',
        { year: variables.year },
      ),
    }),
  });

  return { fetching, setSecuritiesYearEndPrices: execute };
};
