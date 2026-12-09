import { gql } from 'graphql-modules';

export default gql`
  " basic structure of error "
  interface Error {
    " human-readable account of what went wrong "
    message: String!
  }

  " The error member of result unions: an operation whose result is a union with CommonError reports an expected failure as this type, in the data, rather than in the errors list of the response "
  type CommonError implements Error {
    " human-readable account of what went wrong "
    message: String!
  }
`;
