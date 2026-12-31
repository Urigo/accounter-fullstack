import { gql } from 'graphql-modules';

export default gql`
  extend type SecurityBusiness {
    " The security's day-end price (closing price, close, NAV) on a date from an independent market-data provider (EODHD), not from the bank: the last close on or before the date (check its date for how fresh it is). Read from stored prices first; a date the security was held on that is not stored yet is fetched from the provider and saved, so the first read can be slow. Access that only reads gets what is stored. Null when the provider has no listing of the security, or no close is stored by then "
    eodPrice(
      " The date (YYYY-MM-DD) to price the security on "
      date: TimelessDate!
    ): SecurityEodPrice
  }

  extend type Mutation {
    " super-admin only: fetch the day-end prices of every security any tenant holds from the market-data provider (EODHD), for the dates each was held up to yesterday, and store them. Only what was never fetched is asked for, within the request budget "
    syncSecurityEodPrices(
      " The most provider requests this run may make; defaults to EODHD_SYNC_MAX_REQUESTS "
      maxRequests: Int
    ): SecurityEodPricesSyncResult! @requiresAuth
  }

  " A security's day-end price from an external market-data provider "
  type SecurityEodPrice {
    " The market-data provider, e.g. EODHD "
    provider: String!
    " The provider's symbol of the listing the price is of, e.g. VOO.US, SPXS.LSE or IE00B87KCF77.EUFUND "
    symbol: String!
    " The trading day of the close: on or before the date asked for "
    date: TimelessDate!
    " The close per unit as traded on the day, not adjusted for later splits or dividends, in the main unit of its currency (pence divided into pounds); null when the currency is not one Accounter knows "
    close: FinancialAmount
    " The close exactly as the provider reports it, in priceUnit "
    rawClose: Float!
    " The price unit as the provider reports it, e.g. USD, or GBX for pence "
    priceUnit: String
    " The close adjusted by the provider for later splits and dividends, in priceUnit: for returns and charts, not for valuation "
    adjustedClose: Float
  }

  " The result of fetching day-end prices from the market-data provider "
  type SecurityEodPricesSyncResult {
    " Securities (by ISIN and currency) some tenant held "
    securities: Int!
    " Securities looked up at the provider in this run "
    listingsLookedUp: Int!
    " Held securities the provider has no listing of "
    listingsMissing: Int!
    " Price requests sent in this run "
    priceRequests: Int!
    " Closes stored, new or refreshed "
    pricesStored: Int!
    " Price requests the provider answered with no closes at all (holidays only, a listing it no longer carries, or dates older than the plan's history); asked again later "
    requestsWithoutCloses: Int!
    " Price requests whose closes start well after the asked range (the plan's history is shorter, or the listing is younger than the holding); the days before are asked again later "
    requestsShortOfHistory: Int!
    " Price requests still to send when the run stopped; 0 when it finished "
    pendingRequests: Int!
    " Why the run stopped early (BUDGET: its request budget; QUOTA: the provider's daily quota; UNAVAILABLE: the provider failed to answer, a network error, timeout or server error; DEADLINE: the caller's time limit); null when it finished "
    stoppedBy: String
    " Listings whose prices could not be fetched "
    failures: [SecurityEodPricesSyncFailure!]!
    " True when the provider is not configured or another server instance was syncing "
    skipped: Boolean!
  }

  " A listing whose prices could not be fetched "
  type SecurityEodPricesSyncFailure {
    " The provider symbol, or the ISIN when the lookup failed "
    symbol: String!
    " What went wrong "
    message: String!
  }
`;
