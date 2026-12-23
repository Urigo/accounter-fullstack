import { useQuery } from 'urql';
import { FetchMultipleChargesDocument, type FetchMultipleChargesQuery } from '../gql/graphql.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query FetchMultipleCharges($chargeIds: [UUID!]!) {
    chargesByIDs(chargeIDs: $chargeIds) {
      id
      __typename
      metadata {
        transactionsCount
        invoicesCount
      }
      owner {
        id
        name
      }
      tags {
        id
        name
        namePath
      }
      decreasedVAT
      property
      isInvoicePaymentDifferentCurrency
      userDescription
      optionalVAT
      optionalDocuments
    }
  }
`;

export type UseFetchMultipleCharges = (chargeIds: string[]) => {
  data: FetchMultipleChargesQuery | undefined;
  fetching: boolean;
};

/** The charges the merge form offers to merge, with the fields it lets the user pick from. */
export const useFetchMultipleCharges: UseFetchMultipleCharges = chargeIds => {
  const [{ data, fetching }] = useQuery({
    query: FetchMultipleChargesDocument,
    variables: { chargeIds },
  });
  return { data, fetching };
};
