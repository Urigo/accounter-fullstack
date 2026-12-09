import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Every country in the reference list, for picking the country of a business. Not paginated; needs no authentication. "
    allCountries: [Country!]!
  }

  " a country "
  type Country {
    " same value as code "
    id: ID!
    " name of the country, read from the countries reference table "
    name: String!
    " ISO 3166-1 alpha-3 code, for example ISR "
    code: CountryCode!
  }
`;
