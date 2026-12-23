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
      @agent
    " Sets a security's year-end price per unit by hand, usually as of December 31 from the bank's year-end statement, replacing any price already set for that date. The securities fair value charge measures Marketable holdings at a price set for December 31, in place of the bank's market price; regenerate that charge's ledger to apply the change. For several securities at once use setSecuritiesYearEndPrices. Returns the security "
    upsertSecurityPrice(
      " The security's business id "
      businessId: UUID!
      " The price date (YYYY-MM-DD), normally the year end "
      date: TimelessDate!
      " Price of one unit, in the main unit of the currency (not agorot or cents); not negative "
      price: Float!
      " Currency of the price; must be the holding's currency for the fair value charge to use it "
      currency: Currency!
    ): SecurityBusiness!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Removes a security's hand-set price on a date; the fair value charge then falls back on the bank's market price. Returns the security "
    deleteSecurityPrice(
      " The security's business id "
      businessId: UUID!
      " The date (YYYY-MM-DD) of the price to remove "
      date: TimelessDate!
    ): SecurityBusiness!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
  }

  " A security's market price per unit on a date, entered by hand "
  type SecurityPrice {
    id: UUID!
    " The price date "
    date: TimelessDate!
    " Price of one unit, in its currency "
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

  " What the ingested executions add up to. Derived rather than reported, so the numbers are only as complete as the execution history behind them (see historyStartDate); bankBalances compares them with the bank's own figures "
  type SecurityPosition {
    " The security this position belongs to "
    id: UUID!
    " Units held, from the executions alone "
    quantity: Float!
    " Weighted average price paid per unit bought: what the buys paid over the units they bought, sales not taken off and units received at no cash cost (a dividend in kind, a transfer in) not counted. Not the cost of what is held; that is costBasis. Null when nothing was bought "
    averageCost: FinancialAmount
    " Total paid for buys: the sum of their net values, in the security's trade currency, never converted. Not the cost of what is held; that is costBasis. Null when no execution was ingested "
    totalBought: FinancialAmount
    " Sum of the net values of the sales and redemptions, in the security's trade currency; null when no execution was ingested "
    totalSold: FinancialAmount
    " The earliest ingested execution — anything before it is invisible here "
    historyStartDate: TimelessDate
    " Trade date of the latest ingested execution "
    lastExecutionDate: TimelessDate
    " The cost of the units held, what the holding cost (its cost basis, book cost): first in, first out over the security's whole history across the owner's accounts, as the ledger and capital gains compute it. Counts a dividend in kind at its gross value, takes off what sales and redemptions used, and leaves out cancelled buys and a buy the bank reversed the same day. Of one account only when the position was narrowed to it. Null when the position has no known currency "
    costBasis: SecurityPositionCostBasis
    " What the position was worth on a date, how much it's worth at market: the units held at the end of that day, from the executions traded on or before it, times the bank's market price (share price, stock price or quote) on or before it (see SecurityBusiness.marketPrice). Valued per account and added up, each account counting a split from its own booking of it. Of one account only when the position was narrowed to it "
    marketValue(
      " The valuation date (YYYY-MM-DD), e.g. a balance sheet or report date "
      date: TimelessDate!
    ): SecurityMarketValue!
  }

  " The cost of the units a position holds, first in, first out "
  type SecurityPositionCostBasis {
    " The position's id: the security's business id "
    id: UUID!
    " What the units held with a known cost cost, in the security's trade currency, never converted "
    amount: FinancialAmount!
    " Units held whose cost is known: bought, or received as a dividend in kind, in the trade currency "
    coveredQuantity: Float!
    " Units held with no known cost, not in amount: transfers in from outside the owner's accounts, distributions other than a dividend in kind, units paid for in another currency "
    unknownCostQuantity: Float!
    " True when an account holding units has a history that starts mid-position (more units went out than were seen coming in), so amount may be short "
    openingPositionUnknown: Boolean!
  }

  " A position's market value on a date "
  type SecurityMarketValue {
    " The position's id and the date "
    id: ID!
    " The valuation date asked for "
    date: TimelessDate!
    " Units held at the end of the date, from the executions traded on or before it "
    quantity: Float!
    " The security's price the value is taken at: the last one on or before the date, whose own date may be earlier. Its splitFactor counts each split from the earliest account's booking of it. Null when no price is stored by then "
    price: SecurityMarketPrice
    " What the units are worth at the price, in the price's currency: each account's units times the price of a unit as that account held it at the end of the date, added up. That is quantity × price.unitPrice, except across a split: the bank books a split in each account on its own day, and until it does that account still holds the units from before it; and a price older than a split booked by the date is converted to the units after it. Null without a price, or when its currency is not one we know "
    value: FinancialAmount
    " The value in the local currency at the exchange rate of the date. Null without a value, or when no exchange rate is stored for the price's currency by then "
    localValue: FinancialAmount
    " False while value may be off across a split: the price's own split adjustment is not settled (see SecurityMarketPrice.splitAdjustmentConfirmed), or an account bought or sold units between a split taking effect and the bank booking it, so its units mix the units before and after the split until the booking, or a split of unknown ratio lies between the price and the units: the price is not known to be on the side of it the account's units are on at the date. A split's ratio is unknown when the units booked are not a whole multiple of what an account held (a 3-for-2 split, say), when the accounts disagree on it, or when every account traded in the 14 days before its booking and the bank's history does not confirm it; a split booked under another of the security's Poalim keys (a dual listing) counts as one too, unless it is the same split as one of this key's whose ratio is known (ratio within 2%, booked within 14 days): then each account counts it from its own booking, and an account that booked it under both keys on different days from the later one, its value unconfirmed between the two "
    splitAdjustmentConfirmed: Boolean!
  }

  " Where a stored market price comes from "
  enum SecurityMarketPriceSource {
    " A daily close from the bank's market history, for exchange-traded securities "
    HISTORY
    " The bank's last known price and its date, for securities with no market history (bonds, non-traded funds); can be weeks old "
    LAST_KNOWN
  }

  " A security's market price on a date (its share price, stock price or quote), scraped from Bank Hapoalim. Prices are per Poalim key, the bank's own number for a security, as the bank quotes them "
  type SecurityMarketPrice {
    " The id of the stored price: one per Poalim key and date "
    id: UUID!
    " The Poalim key the price is quoted for: the bank's own number for the security "
    securityKey: String!
    " The trading day of the close, or the date of a last known price: how fresh the price is "
    date: TimelessDate!
    source: SecurityMarketPriceSource!
    " The close exactly as the bank stores it: in the price units of currencyDivider, and for a foreign security adjusted by the bank for every later split "
    closePrice: Float!
    " 1 when closePrice is in the currency's main unit; 100 when it is in agorot, cents or pence, or percent of face value for a bond "
    currencyDivider: Int!
    " The bank's currency code for the price, as it sends it "
    currencyCode: String
    " What closePrice is multiplied by to give the price of one unit as the owner's executions count units on the date: a split counts from the bank's booking of it, a few trading days after it takes effect. The product of the ratios of the splits booked after the date that this price is already on the basis after: for a foreign security, the bank's rewrite of its past prices after a split (a price stored before the rewrite, and kept, is not multiplied); for any real price (every Tel Aviv price, and a last known one), only a price from between the day the split took effect and its booking. 1 when the bank does not say whether the security is foreign, and then unconfirmed for a price before a split's booking "
    splitFactor: Float!
    " False while it is not known whether this stored price was rewritten by the bank, which rewrites a foreign security's past prices after a split. Such a split is left out of splitFactor. With no scrape since the split's booking, the next scrape settles it. When the bank rewrote only after the booking, it settles once the user applies that restatement of the history. When the bank's rewrite contradicts the split's ratio, or is one no split explains (all prices up to the last one it changed), it stays false. For a real price (every Tel Aviv price, and a last known one), false in the 14 days before a split's booking when the day the split took effect is not known: for Tel Aviv, no close in them dropped by the split's ratio; for a foreign security, no restatement of the bank's history says. When the bank does not say whether the security is foreign, false for every price before a split's booking. Also false before a split of unknown ratio (see SecurityMarketValue.splitAdjustmentConfirmed): for a Tel Aviv security in the 14 days before its booking, otherwise for every price before it. A rewrite of the history by more than 10% that no split explains leaves the prices it changed false whatever the security's market "
    splitAdjustmentConfirmed: Boolean!
    " The price of one unit on the date, in the units the owner's executions count then: closePrice × splitFactor ÷ currencyDivider. Its raw amount is exact; its formatted amount is rounded for display. Null when currencyCode is not a currency we know. A bond's price is clean: accrued interest is not included "
    unitPrice: FinancialAmount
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
    " The bank's market price of the security on a date (its share price, stock price or quote): the last price stored on or before it, since every security has its own trading calendar (check its date for how fresh it is). When the security has several Poalim keys, the newest price of any of them; for a security listed both in Tel Aviv and abroad that is one listing's price. Null when none is stored by then "
    marketPrice(
      " The date (YYYY-MM-DD) to price the security on "
      date: TimelessDate!
    ): SecurityMarketPrice
    " The bank's stored market prices of the security (price history, quotes) from one date to another, both included, oldest first: one per trading day, of every Poalim key the security has "
    marketPriceHistory(
      " First date (YYYY-MM-DD), inclusive "
      from: TimelessDate!
      " Last date (YYYY-MM-DD), inclusive "
      to: TimelessDate!
    ): [SecurityMarketPrice!]!
    " Market prices entered for the security, newest first "
    prices: [SecurityPrice!]!
  }

  " One source's name for a security "
  type SecurityIdentifier {
    id: UUID!
    " Which source's naming scheme the value belongs to "
    type: SecurityIdentifierType!
    " The identifier itself: the Poalim key (the bank's own security number) or the ISIN "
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
