import { gql } from 'graphql-modules';

export default gql`
  " Someone who signs a printed annual tax form (form 1214, form 6111) for the company "
  type TaxFormSignatory {
    " The signatory's name; may be empty while only the role is set "
    name: String!
    " The signatory's role in the company, such as director; may be empty "
    title: String!
  }
`;
