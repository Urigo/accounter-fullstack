// Written by `yarn workspace @accounter/client mirror:relay` (mirror-relay-documents.ts)
// from the urql query `BusinessScreen`. Do not edit: change that query and run the command again.
import { graphql } from 'relay-runtime';
import type { BusinessScreenQuery, BusinessScreenQueryVariables } from '../../gql/graphql.js';
import type { MirroredQuery } from '../mirrored-query.js';

export const businessScreenQuery: MirroredQuery<BusinessScreenQuery, BusinessScreenQueryVariables> =
  graphql`
    query BusinessScreenQuery($businessId: UUID!) {
      financialEntity(id: $businessId) {
        __typename
        id
        ... on Business {
          ... on Business {
            id
            ... on LtdFinancialEntity {
              clientInfo {
                id
              }
              adminInfo {
                id
              }
              securityInfo {
                id
              }
            }
            ... on LtdFinancialEntity {
              id
              clientInfo {
                id
                integrations {
                  id
                  greenInvoiceInfo {
                    businessId
                    greenInvoiceId
                  }
                  hiveId
                  linearId
                  slackChannelKey
                  notionId
                  workflowyUrl
                }
              }
            }
            ... on Business {
              __typename
              id
              name
              createdAt
              isActive
              ... on LtdFinancialEntity {
                governmentId
                adminInfo {
                  id
                }
                clientInfo {
                  id
                }
              }
            }
            ... on Business {
              __typename
              id
              ... on LtdFinancialEntity {
                name
                hebrewName
                country {
                  id
                  code
                }
                governmentId
                address
                city
                zipCode
                email
                phoneNumber
                website
                clientInfo {
                  id
                  emails
                }
              }
            }
            ... on Business {
              __typename
              id
              pcn874RecordType
              irsCode
              isActive
              ownerId
              ... on LtdFinancialEntity {
                optionalVAT
                exemptDealer
                isReceiptEnough
                isDocumentsOptional
                sortCode {
                  id
                  key
                  defaultIrsCode
                }
                taxCategory {
                  id
                }
                suggestions {
                  phrases
                  emails
                  tags {
                    id
                  }
                  description
                  emailListener {
                    internalEmailLinks
                    emailBody
                    attachments
                  }
                }
                clientInfo {
                  id
                }
              }
            }
            ... on Business {
              __typename
              id
              ... on LtdFinancialEntity {
                adminInfo {
                  id
                  registrationDate
                  withholdingTaxAnnualIds {
                    id
                    year
                  }
                  withholdingTaxCompanyId
                  socialSecurityEmployerIds {
                    id
                    year
                  }
                  socialSecurityDeductionsId
                  taxAdvancesAnnualIds {
                    id
                    year
                  }
                  taxAdvancesRates {
                    date
                    rate
                  }
                  taxAssessingOffice
                  taxRepresentativeName
                  taxRepresentativeLicense
                }
              }
            }
          }
        }
      }
    }
  `;
