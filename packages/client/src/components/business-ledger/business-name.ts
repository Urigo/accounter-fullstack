import { graphql } from 'react-relay';

/** The name of a business, for the breadcrumb of its full-screen ledger (`businessLedgerLoader`). */
export const businessNameQuery = graphql`
  query BusinessNameQuery($businessId: UUID!) {
    financialEntity(id: $businessId) {
      __typename
      id
      name
    }
  }
`;
