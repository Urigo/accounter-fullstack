import { graphql } from 'react-relay';
import type { UseFetchMultipleChargesQuery } from '../relay/__generated__/UseFetchMultipleChargesQuery.graphql.js';
import { useSectionQuery } from '../relay/section-query.js';

const query = graphql`
  query UseFetchMultipleChargesQuery($chargeIds: [UUID!]!) {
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

export type ChargeToMerge = UseFetchMultipleChargesQuery['response']['chargesByIDs'][number];

/** The charges the merge form offers to merge, with the fields it lets the user pick from. */
export function useFetchMultipleCharges(chargeIds: string[]): {
  data: UseFetchMultipleChargesQuery['response'] | undefined;
  fetching: boolean;
} {
  const [{ data, fetching }] = useSectionQuery<UseFetchMultipleChargesQuery>(query, { chargeIds });
  return { data, fetching };
}
