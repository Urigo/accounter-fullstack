// Written by `yarn workspace @accounter/client mirror:relay` (mirror-relay-documents.ts)
// from the urql query `BusinessSecuritySection`. Do not edit: change that query and run the command again.
import { graphql } from 'relay-runtime';
import type {
  BusinessSecuritySectionQuery,
  BusinessSecuritySectionQueryVariables,
} from '../../gql/graphql.js';
import type { MirroredQuery } from '../mirrored-query.js';

export const businessSecuritySectionQuery: MirroredQuery<
  BusinessSecuritySectionQuery,
  BusinessSecuritySectionQueryVariables
> = graphql`
  query BusinessSecuritySectionQuery($businessId: UUID!, $financialAccountId: UUID) {
    securityBusinessHistory(businessId: $businessId, financialAccountId: $financialAccountId) {
      id
      accounts {
        id
        name
      }
      security {
        id
        isin
        symbol
        engName
        hebName
        isTradable
        currencyCode
        prices {
          id
          date
          price {
            formatted
            raw
            currency
          }
        }
        ... on SecurityBusiness {
          id
          isin
          exchange
          currencyCode
          itemType
          stockType
          isEtf
          isForeign
        }
        identifiers {
          id
          type
          value
        }
      }
      position {
        id
        quantity
        averageCost {
          formatted
        }
        totalBought {
          formatted
        }
        totalSold {
          formatted
        }
        historyStartDate
        lastExecutionDate
      }
      executions {
        id
        charge {
          id
        }
        execution {
          id
          ... on SecurityExecution {
            id
            tradeDate
            valueDate
            settlementDate
            tradeType
            transactionType
            paymentType
            quantity
            tradePrice
            tradeGrossValue {
              formatted
            }
            netValue {
              formatted
            }
            tradeCommission {
              formatted
            }
            managementFees {
              formatted
            }
            israelTaxValue {
              raw
              formatted
            }
            foreignTaxValue {
              raw
              formatted
            }
            israelTaxValueByPayments {
              raw
              formatted
            }
            capitalTaxValue {
              raw
              formatted
            }
          }
        }
      }
    }
  }
`;
