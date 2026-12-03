import { gql } from 'graphql-modules';

export default gql`
  " query root "
  type Query {
    ping: Boolean
  }

  " mutation root "
  type Mutation {
    pong: Boolean
  }

  # Directives

  # With the arguments of the incremental delivery proposal. Declaring the directives here keeps
  # the server from adding its own definitions, so without the label argument it would reject
  # every operation that labels its deferred parts, as Relay does.

  " Defer directive "
  directive @defer(if: Boolean! = true, label: String) on FRAGMENT_SPREAD | INLINE_FRAGMENT

  " Stream directive "
  directive @stream(
    if: Boolean! = true
    label: String
    initialCount: Int = 0
  ) on FIELD | FRAGMENT_SPREAD | INLINE_FRAGMENT

  # Scalars

  " Date "
  scalar DateTime
  " Date with no time of day "
  scalar TimelessDate
  " Rate "
  scalar Rate
  " URL "
  scalar URL
  " File "
  scalar FileScalar
  " UUID "
  scalar UUID
  " BigInt "
  scalar BigInt
  " Country Code "
  scalar CountryCode

  # Common Types

  " a date range "
  type DateRange {
    start: TimelessDate!
    end: TimelessDate!
  }

  " Represent financial amount "
  type FinancialAmount {
    " the raw amount, for example: 19.99 "
    raw: Float!
    " formatted value with the currency symbol, like: 10$ "
    formatted: String!
    " currency of the amount "
    currency: Currency!
  }

  " input variables for updateCharge.FinancialAmount"
  input FinancialAmountInput {
    raw: Float!
    currency: Currency!
  }

  " Represent financial rounded amount with Int values "
  type FinancialIntAmount {
    " the raw amount, for example: 19 "
    raw: Int!
    " formatted value with the currency symbol, like: 10$ "
    formatted: String!
    " currency of the amount "
    currency: Currency!
  }

  " All possible currencies "
  enum Currency {
    " FIAT currencies "
    AUD
    CAD
    EUR
    GBP
    ILS
    JPY
    SEK
    USD
    " Crypto currencies "
    ETH
    GRT
    USDC
  }

  " an object a client can fetch again by its id alone, with Query.node; the id is unique across every type "
  interface Node {
    id: ID!
  }

  " where a window of a cursor connection sits in its list: the PageInfo of the GraphQL Cursor Connections specification, under a name of its own because PageInfo is the type of the page-number lists "
  type ConnectionPageInfo {
    hasNextPage: Boolean!
    hasPreviousPage: Boolean!
    " cursor of the first edge in the window, null when it is empty "
    startCursor: String
    " cursor of the last edge in the window, null when it is empty "
    endCursor: String
  }

  " meta info for page pagination "
  type PageInfo {
    totalPages: Int!
    totalRecords: Int!
    currentPage: Int
    pageSize: Int
  }
`;
