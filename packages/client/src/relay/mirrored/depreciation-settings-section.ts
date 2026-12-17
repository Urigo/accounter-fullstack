// Written by `yarn workspace @accounter/client mirror:relay` (mirror-relay-documents.ts)
// from the urql query `DepreciationSettingsSection`. Do not edit: change that query and run the command again.
import { graphql } from 'relay-runtime';
import type {
  DepreciationSettingsSectionQuery,
  DepreciationSettingsSectionQueryVariables,
} from '../../gql/graphql.js';
import type { MirroredQuery } from '../mirrored-query.js';

export const depreciationSettingsSectionQuery: MirroredQuery<
  DepreciationSettingsSectionQuery,
  DepreciationSettingsSectionQueryVariables
> = graphql`
  query DepreciationSettingsSectionQuery {
    adminContext {
      id
      accumulatedDepreciationTaxCategory {
        id
        name
      }
      rndDepreciationExpensesTaxCategory {
        id
        name
      }
      gnmDepreciationExpensesTaxCategory {
        id
        name
      }
      marketingDepreciationExpensesTaxCategory {
        id
        name
      }
      depreciationDisposalGainTaxCategory {
        id
        name
      }
      depreciationDisposalLossTaxCategory {
        id
        name
      }
      depreciationCorrectionTaxCategory {
        id
        name
      }
    }
  }
`;
