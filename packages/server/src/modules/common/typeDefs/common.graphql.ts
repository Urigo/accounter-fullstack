import { gql } from 'graphql-modules';

export default gql`
  " query root "
  type Query {
    " Health check: always returns true and reads nothing. "
    ping: Boolean
  }

  " mutation root "
  type Mutation {
    " Placeholder that anchors the Mutation type. It has no resolver: it changes nothing and always returns null. "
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

  " A point in time, as an ISO 8601 date-time string with a time zone, for example 2024-03-01T10:00:00.000Z "
  scalar DateTime
  " A calendar date with no time of day and no time zone, as a YYYY-MM-DD string, for example 2024-03-01. Any other format is rejected "
  scalar TimelessDate
  " An exchange rate between two currencies, as a number "
  scalar Rate
  " An absolute URL, as a string "
  scalar URL
  " An uploaded file, sent as a file part of a multipart request "
  scalar FileScalar
  " A UUID, as a string of hexadecimal digits in the 8-4-4-4-12 form "
  scalar UUID
  " A whole number that may be too large for Int "
  scalar BigInt
  " A country code as defined by ISO 3166-1 alpha-3: three letters, for example ISR. Letter case is ignored "
  scalar CountryCode

  # Common Types

  " a date range "
  type DateRange {
    " first day of the range "
    start: TimelessDate!
    " last day of the range "
    end: TimelessDate!
  }

  " An amount of money with its currency. Whether a negative amount means money out or a credit depends on the field that returns it "
  type FinancialAmount {
    " the raw amount, for example: 19.99 "
    raw: Float!
    " display string: the currency symbol, a space, then the amount with thousands separators and two decimals (more decimals for amounts under 0.05) "
    formatted: String!
    " currency of the amount "
    currency: Currency!
  }

  " An amount of money with its currency, as an input "
  input FinancialAmountInput {
    " the amount as a number, for example 19.99 "
    raw: Float!
    " currency of the amount "
    currency: Currency!
  }

  " Represent financial rounded amount with Int values "
  type FinancialIntAmount {
    " the amount rounded to a whole number, for example: 19 "
    raw: Int!
    " display string: the currency symbol, a space, then the rounded amount with thousands separators "
    formatted: String!
    " currency of the amount "
    currency: Currency!
  }

  " All possible currencies: the fiat currencies AUD, CAD, EUR, GBP, ILS, JPY, SEK and USD, and the crypto currencies ETH, GRT and USDC "
  enum Currency {
    " Australian dollar "
    AUD
    " Canadian dollar "
    CAD
    " euro "
    EUR
    " British pound "
    GBP
    " Israeli new shekel "
    ILS
    " Japanese yen "
    JPY
    " Swedish krona "
    SEK
    " US dollar "
    USD
    " Ether, a crypto currency "
    ETH
    " GRT, a crypto currency "
    GRT
    " USDC, a crypto currency "
    USDC
  }

  " an object a client can fetch again by its id alone, with Query.node; the id is unique across every type "
  interface Node {
    id: ID!
  }

  " where a window of a cursor connection sits in its list: the PageInfo of the GraphQL Cursor Connections specification, under a name of its own because PageInfo is the type of the page-number lists "
  type ConnectionPageInfo {
    " true when matching rows come after this window. False for a first: 0 count, which asks for no window: totalCount is then the whole answer "
    hasNextPage: Boolean!
    hasPreviousPage: Boolean!
    " cursor of the first edge in the window, null when it is empty "
    startCursor: String
    " cursor of the last edge in the window, null when it is empty "
    endCursor: String
  }

  " meta info for page pagination. The figures describe the whole list the query matched, not only the page returned "
  type PageInfo {
    " number of pages in the whole list at the requested page size "
    totalPages: Int!
    " number of records in the whole list, across all pages "
    totalRecords: Int!
    " the page this result holds; null from queries that do not report it. Page numbering is not uniform across queries (some count from 0, some from 1): see the description of the query "
    currentPage: Int
    " the page size applied; null when none was requested or the query does not report it "
    pageSize: Int
  }
`;
