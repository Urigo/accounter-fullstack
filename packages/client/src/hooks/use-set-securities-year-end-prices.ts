import {
  SetSecuritiesYearEndPricesDocument,
  type SetSecuritiesYearEndPricesMutationVariables,
} from '../gql/graphql.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation SetSecuritiesYearEndPrices($year: Int!, $prices: [SecurityYearEndPriceInput!]!) {
    setSecuritiesYearEndPrices(year: $year, prices: $prices) {
      year
    }
  }
`;

type UseSetSecuritiesYearEndPrices = {
  fetching: boolean;
  /** The year saved, or nothing when saving failed (the hook already reported it) */
  setSecuritiesYearEndPrices: (
    variables: SetSecuritiesYearEndPricesMutationVariables,
  ) => Promise<number | void>;
};

/** Sets or removes the 31/12 prices of several securities at once, all or none */
export const useSetSecuritiesYearEndPrices = (): UseSetSecuritiesYearEndPrices => {
  const { fetching, execute } = useApiMutation({
    document: SetSecuritiesYearEndPricesDocument,
    notificationId: variables => `securitiesYearEndPrices-${variables.year}`,
    loadingMessage: 'Saving year-end prices',
    errorMessage: 'Error saving year-end prices',
    select: data => data.setSecuritiesYearEndPrices.year,
    successToast: (_, variables) => ({
      description: `Year-end prices saved. Regenerate the ${variables.year} securities fair value charge to book them.`,
    }),
  });

  return { fetching, setSecuritiesYearEndPrices: execute };
};
