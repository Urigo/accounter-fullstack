import { gql } from 'graphql-modules';

export default gql`
  " The tax authority's own form (form 1214, form 6111), filled in from a transmission file, for the company to sign "
  type TaxFormForSignature {
    " Suggested file name, ending in .pdf "
    fileName: String!
    " The PDF, as base64 "
    encodedContent: String!
    " How many pages it has: the official form's own, then continuation sheets for what the form has no room for "
    pages: Int!
    " What the official form has no room for and is on the continuation sheets, in Hebrew: values by their names, and the places where further signatories sign; empty when everything is on the form itself. Tell whoever signs "
    onContinuationSheet: [String!]!
  }
`;
