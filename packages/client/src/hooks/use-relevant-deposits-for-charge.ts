import { graphql } from 'react-relay';
import type { UseRelevantDepositsForChargeQuery } from '../relay/__generated__/UseRelevantDepositsForChargeQuery.graphql.js';
import { useSectionQuery } from '../relay/section-query.js';

const query = graphql`
  query UseRelevantDepositsForChargeQuery($chargeId: UUID!) {
    relevantDepositsForCharge(chargeId: $chargeId) {
      id
      deposits {
        id
        name
        currency
        isOpen
      }
      error
      suggestedOpenDate
    }
  }
`;

export const useRelevantDepositsForCharge = (chargeId: string) => {
  const [{ data, fetching, error }] = useSectionQuery<UseRelevantDepositsForChargeQuery>(query, {
    chargeId,
  });

  return {
    fetching,
    error,
    deposits: data?.relevantDepositsForCharge.deposits ?? [],
    conflictError: data?.relevantDepositsForCharge.error ?? null,
    suggestedOpenDate: data?.relevantDepositsForCharge.suggestedOpenDate ?? null,
  };
};
