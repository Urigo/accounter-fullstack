// Written by `yarn workspace @accounter/client mirror:relay` (mirror-relay-documents.ts)
// from the urql query `ContractBasedDocumentDraft`. Do not edit: change that query and run the command again.
import { graphql } from 'relay-runtime';
import type {
  ContractBasedDocumentDraftQuery,
  ContractBasedDocumentDraftQueryVariables,
} from '../../gql/graphql.js';
import type { MirroredQuery } from '../mirrored-query.js';

export const contractBasedDocumentDraftQuery: MirroredQuery<
  ContractBasedDocumentDraftQuery,
  ContractBasedDocumentDraftQueryVariables
> = graphql`
  query ContractBasedDocumentDraftQuery($issueMonth: TimelessDate!, $contractId: UUID!) {
    periodicalDocumentDraftsByContracts(issueMonth: $issueMonth, contractIds: [$contractId]) {
      ... on DocumentDraft {
        description
        remarks
        footer
        type
        date
        dueDate
        language
        currency
        vatType
        discount {
          amount
          type
        }
        rounding
        signed
        maxPayments
        client {
          id
          originalBusiness {
            id
            name
          }
          integrations {
            id
          }
          emails
          ... on Client {
            id
            originalBusiness {
              id
              address
              city
              zipCode
              country {
                id
                code
              }
              governmentId
              name
              phoneNumber
            }
            emails
          }
        }
        income {
          currency
          currencyRate
          description
          itemId
          price
          quantity
          vatRate
          vatType
        }
        payment {
          currency
          currencyRate
          date
          price
          type
          bankName
          bankBranch
          bankAccount
          chequeNum
          accountId
          transactionId
          cardType
          cardNum
          numPayments
          firstPayment
        }
        linkedDocumentIds
        linkedPaymentId
        linkType
      }
    }
  }
`;
