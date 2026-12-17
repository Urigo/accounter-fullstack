// Written by `yarn workspace @accounter/client mirror:relay` (mirror-relay-documents.ts)
// from the urql query `SecuritiesSettingsSection`. Do not edit: change that query and run the command again.
import { graphql } from 'relay-runtime';
import type {
  SecuritiesSettingsSectionQuery,
  SecuritiesSettingsSectionQueryVariables,
} from '../../gql/graphql.js';
import type { MirroredQuery } from '../mirrored-query.js';

export const securitiesSettingsSectionQuery: MirroredQuery<
  SecuritiesSettingsSectionQuery,
  SecuritiesSettingsSectionQueryVariables
> = graphql`
  query SecuritiesSettingsSectionQuery {
    adminContext {
      id
      securitiesContext {
        id
        foreignSecuritiesBusiness {
          id
          name
        }
        sortCode {
          id
          key
          name
        }
        taxCategories {
          id
          key
          taxCategory {
            id
            name
          }
        }
      }
    }
  }
`;
