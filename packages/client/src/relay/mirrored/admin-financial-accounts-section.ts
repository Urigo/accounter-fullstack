// Written by `yarn workspace @accounter/client mirror:relay` (mirror-relay-documents.ts)
// from the urql query `AdminFinancialAccountsSection`. Do not edit: change that query and run the command again.
import { graphql } from 'relay-runtime';
import type {
  AdminFinancialAccountsSectionQuery,
  AdminFinancialAccountsSectionQueryVariables,
} from '../../gql/graphql.js';
import type { MirroredQuery } from '../mirrored-query.js';

export const adminFinancialAccountsSectionQuery: MirroredQuery<
  AdminFinancialAccountsSectionQuery,
  AdminFinancialAccountsSectionQueryVariables
> = graphql`
  query AdminFinancialAccountsSectionQuery($adminId: UUID!) {
    financialAccountsByOwner(ownerId: $adminId) {
      id
      __typename
      name
      number
      type
      privateOrBusiness
      accountTaxCategories {
        id
        currency
        taxCategory {
          id
          name
        }
        nonTradableTaxCategory {
          id
          name
        }
      }
      ... on BankFinancialAccount {
        bankNumber
        branchNumber
        iban
        swiftCode
        extendedBankNumber
        partyPreferredIndication
        partyAccountInvolvementCode
        accountDealDate
        accountUpdateDate
        metegDoarNet
        kodHarshaatPeilut
        accountClosingReasonCode
        accountAgreementOpeningDate
        serviceAuthorizationDesc
        branchTypeCode
        mymailEntitlementSwitch
        productLabel
      }
    }
  }
`;
