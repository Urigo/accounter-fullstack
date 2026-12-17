// Written by `yarn workspace @accounter/client mirror:relay` (mirror-relay-documents.ts)
// from the urql query `TaxIncentivesSection`. Do not edit: change that query and run the command again.
import { graphql } from 'relay-runtime';
import type {
  TaxIncentivesSectionQuery,
  TaxIncentivesSectionQueryVariables,
} from '../../gql/graphql.js';
import type { MirroredQuery } from '../mirrored-query.js';

export const taxIncentivesSectionQuery: MirroredQuery<
  TaxIncentivesSectionQuery,
  TaxIncentivesSectionQueryVariables
> = graphql`
  query TaxIncentivesSectionQuery($adminBusinessId: UUID!) {
    adminBusiness(id: $adminBusinessId) {
      id
      vcInvestmentYear
      taxIncentiveRegimes {
        id
        regime
        isIndustrial
        developmentArea
        areaAShare
        fromYear
        toYear
        electionYear
        form908FiledOn
        noticeDate
        taxRulingReference
        approvalStatus
        approvalAuthority
        approvalDate
      }
    }
  }
`;
