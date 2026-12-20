import { graphql } from 'react-relay';
import type { FetchMultipleChargesQuery as RelayQuery } from '../__generated__/FetchMultipleChargesQuery.graphql.js';
import type { FetchMultipleChargesQuery } from '../../gql/graphql.js';
import type { UseFetchMultipleCharges } from '../../hooks/use-fetch-multiple-charges.js';
import { useSectionQuery } from '../section-query.js';

/** The fields the merge form shows of each charge, as the urql query of the same use asks. */
const query = graphql`
  query FetchMultipleChargesQuery($chargeIds: [UUID!]!) {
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

/** `useFetchMultipleCharges` through Relay. */
export const useFetchMultipleChargesRelay: UseFetchMultipleCharges = chargeIds => {
  const [{ data, fetching }] = useSectionQuery<RelayQuery>(query, { chargeIds });
  // The same fields as the urql query's, so the same shape.
  return { data: data as unknown as FetchMultipleChargesQuery | undefined, fetching };
};
