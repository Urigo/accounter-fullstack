import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Every business that stands for a traded security, for pickers scoped to securities. No pagination and no guaranteed order; for what is held of each use securityHoldings "
    allSecurityBusinesses: [LtdFinancialEntity!]! @requiresAuth
    " The full ingested life of one security: its holding and every execution, oldest first, each with the bank transaction and charge matched to it. Fails when businessId is not a security business "
    securityBusinessHistory(
      " The security's business id, as returned by securityHoldings or allSecurityBusinesses "
      businessId: UUID!
      " Narrow the position and the executions to one account's; omitted means every account. An account that is not a bank account, or is unknown, matches no execution "
      financialAccountId: UUID
    ): SecurityBusinessHistory! @requiresAuth
    " Every security the tenant holds, with the position its executions add up to. Closed positions — sold out, or never ingested — are left out unless asked for "
    securityHoldings(
      " Also return closed positions: securities whose executions add up to no units, or that have no ingested execution "
      includeClosed: Boolean = false
      " Compute each position from one account's executions only, so includeClosed then judges what that account holds; omitted means every account added up "
      financialAccountId: UUID
    ): [SecurityHolding!]! @requiresAuth
    " The accounts any security was traded in — what securityHoldings can be narrowed to. An execution whose account matches no bank financial account is left out here, though it still counts toward the unfiltered holdings "
    securityAccounts: [FinancialAccount!]! @requiresAuth
    " Ingested executions across securities, newest first — deliberately the opposite of securityBusinessHistory, whose oldest-first order the position calculation depends on "
    securityExecutions(
      " Which securities, period and execution types; omitted means every execution of every security "
      filters: SecurityExecutionsFilter
      " Zero-based page number; the first page is 0 "
      page: Int = 0
      " Executions per page; null also means 100 "
      limit: Int = 100
      " Resolve the cash movement, and so the charge, behind each execution. The pairing is greedy and one-to-one over a security's whole history, so it cannot be computed from a page — the same execution would report a different charge at a different page size. Asking for it therefore switches to an unpaginated match per security, and caps how many securities the filter may resolve to "
      includeCharges: Boolean = false
    ): PaginatedSecurityExecutions! @requiresAuth
  }

  extend type Mutation {
    " Put a security in the Marketable group (isTradable true) or the Long-Term Investments group (false). A Long-Term Investments security's holding is booked to its securities account's Long-Term Investments tax category for the currency; regenerate the ledger of its charges to apply the change "
    updateSecurityBusinessTradability(businessId: UUID!, isTradable: Boolean!): SecurityBusiness!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Set a security's market price per unit on a date (usually 31/12, from the bank's year-end statement), replacing any price already set for that date. The year-end securities fair value charge measures Marketable holdings at it; regenerate that charge to apply the change "
    upsertSecurityPrice(
      businessId: UUID!
      date: TimelessDate!
      price: Float!
      currency: Currency!
    ): SecurityBusiness! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Remove a security's price on a date "
    deleteSecurityPrice(businessId: UUID!, date: TimelessDate!): SecurityBusiness!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " A security's market price per unit on a date, entered by hand "
  type SecurityPrice {
    id: UUID!
    date: TimelessDate!
    price: FinancialAmount!
  }

  " Which securities, over what period, of what kind. The three identity filters (securityBusinessIds, isins, symbols) union with each other — they are three ways of naming the same axis — while dates and types narrow on top. Naming none of them means every security the tenant has "
  input SecurityExecutionsFilter {
    " Security business ids — the same ids securityHoldings returns "
    securityBusinessIds: [UUID!]
    " ISINs of the securities, matched exactly "
    isins: [String!]
    " Matched case-insensitively against the security's cached symbol "
    symbols: [String!]
    " Earliest trade date to include (YYYY-MM-DD), inclusive "
    fromTradeDate: TimelessDate
    " Latest trade date to include (YYYY-MM-DD), inclusive "
    toTradeDate: TimelessDate
    " Keep only executions of these trade types, e.g. DIVIDEND_PAYMENT for dividends; omitted or empty means all "
    tradeTypes: [SecurityTradeType!]
    " Keep only executions the bank files under these buckets; omitted or empty means all "
    transactionTypes: [SecurityTransactionType!]
  }

  " A page of executions, each carrying the security it belongs to "
  type PaginatedSecurityExecutions {
    " The executions of this page, newest trade date first "
    nodes: [SecurityHistoryExecution!]!
    " totalRecords counts every execution the filter matches; currentPage is the zero-based page asked for "
    pageInfo: PageInfo!
  }

  " One security and what is held of it, without the execution history behind it "
  type SecurityHolding {
    " The security's business id — the same id its own page is keyed by "
    id: UUID!
    " The security: ISIN, symbol, names, currency "
    security: SecurityBusiness!
    " Units held and amounts bought and sold, derived from the ingested executions "
    position: SecurityPosition!
  }

  " Everything a security business page shows "
  type SecurityBusinessHistory {
    " The security's business id "
    id: UUID!
    " The security: ISIN, symbol, names, currency "
    security: SecurityBusiness!
    " What the listed executions add up to; of one account only when the history was narrowed to it "
    position: SecurityPosition!
    " Every ingested execution, oldest first "
    executions: [SecurityHistoryExecution!]!
    " The accounts this security was traded in, whatever account the history was narrowed to "
    accounts: [FinancialAccount!]!
  }

  " What the ingested executions add up to. Derived rather than reported — the bank's own holdings are not ingested, so the numbers are only as complete as the execution history behind them (see historyStartDate) "
  type SecurityPosition {
    " The security this position belongs to "
    id: UUID!
    " Units held, from the executions alone "
    quantity: Float!
    " Weighted average paid per unit bought; null when nothing was bought "
    averageCost: FinancialAmount
    " Sum of the net values of the buys, in the security's trade currency, never converted; null when no execution was ingested "
    totalBought: FinancialAmount
    " Sum of the net values of the sales and redemptions, in the security's trade currency; null when no execution was ingested "
    totalSold: FinancialAmount
    " The earliest ingested execution — anything before it is invisible here "
    historyStartDate: TimelessDate
    " Trade date of the latest ingested execution "
    lastExecutionDate: TimelessDate
  }

  " An execution with the cash movement behind it "
  type SecurityHistoryExecution {
    id: UUID!
    " The execution as the bank's portfolio feed reports it "
    execution: SecurityExecution!
    " The security this execution belongs to — what a cross-security list groups by "
    securityBusiness: SecurityBusiness!
    " The charge the matched cash movement belongs to; null when no movement was matched. From securityExecutions without includeCharges no movement is matched, so it is set only for an execution a charge books directly with no cash movement, such as a stock distribution "
    charge: Charge
    " The bank transaction that moved the cash of this execution. Always null from securityExecutions unless includeCharges is true; null when no transaction was matched "
    transaction: Transaction
  }

  extend type LtdFinancialEntity {
    " Security details; set only when this business stands for a single traded security "
    securityInfo: SecurityBusiness
  }

  " A business that stands for one traded security, identified by its ISIN "
  type SecurityBusiness {
    id: UUID!
    " The tenant this security belongs to, so rows from several businesses stay distinguishable "
    ownerId: UUID!
    " The business this security is represented by "
    business: LtdFinancialEntity!
    " International securities identification number; the identity the security is keyed by, unique per owner "
    isin: String!
    " How every ingesting source names this security "
    identifiers: [SecurityIdentifier!]!
    " Descriptors cached from the ingested rows; the securities feeds stay the source of truth "
    symbol: String
    " English name "
    engName: String
    " Hebrew name "
    hebName: String
    " Exchange label, as the source reports it "
    exchange: String
    " The currency the security trades in; null when the source reported one we do not know "
    currencyCode: Currency
    " Instrument type label, as the source reports it (free text) "
    itemType: String
    stockType: String
    " Whether the source flags the security as an ETF; null when unknown "
    isEtf: Boolean
    " Whether the issuer country differs from the tenant's own country, judged by the ISIN country prefix when the issuer country is missing; null when neither is readable "
    isForeign: Boolean
    " The issuer's country as the bank reports it (ISO 3166-1 alpha-2); null when not reported "
    issuerCountryCode: String
    " Marketable (true) or Long-Term Investments (false): picks which of its securities account's tax categories its holding is booked to "
    isTradable: Boolean!
    " Market prices entered for the security, newest first "
    prices: [SecurityPrice!]!
  }

  " One source's name for a security "
  type SecurityIdentifier {
    id: UUID!
    " Which source's naming scheme the value belongs to "
    type: SecurityIdentifierType!
    " The identifier itself: the Poalim key or the ISIN "
    value: String!
  }

  " The sources a security can be identified by "
  enum SecurityIdentifierType {
    " Poalim's proprietary security key, as carried by transaction descriptions "
    POALIM_SECURITY_KEY
    " International securities identification number "
    ISIN
  }
`;
