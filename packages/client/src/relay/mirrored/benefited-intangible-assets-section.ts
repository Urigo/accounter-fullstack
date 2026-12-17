// Written by `yarn workspace @accounter/client mirror:relay` (mirror-relay-documents.ts)
// from the urql query `BenefitedIntangibleAssetsSection`. Do not edit: change that query and run the command again.
import { graphql } from 'relay-runtime';
import type {
  BenefitedIntangibleAssetsSectionQuery,
  BenefitedIntangibleAssetsSectionQueryVariables,
} from '../../gql/graphql.js';
import type { MirroredQuery } from '../mirrored-query.js';

export const benefitedIntangibleAssetsSectionQuery: MirroredQuery<
  BenefitedIntangibleAssetsSectionQuery,
  BenefitedIntangibleAssetsSectionQueryVariables
> = graphql`
  query BenefitedIntangibleAssetsSectionQuery($adminBusinessId: UUID!) {
    adminBusiness(id: $adminBusinessId) {
      id
      taxIncentiveRegimes {
        id
        regime
      }
      benefitedIntangibleAssets {
        id
        kind
        description
        developmentStartDate
        fromYear
        toYear
        productGroup
        openingQualifyingRd
        openingTotalRd
        openingAsOfYear
      }
    }
  }
`;
