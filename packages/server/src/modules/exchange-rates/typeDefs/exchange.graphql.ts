import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " get exchage rates by date "
    exchangeRates(date: TimelessDate): ExchangeRates @requiresAuth
  }

  extend type Mutation {
    " super-admin only: pull Bank of Israel exchange rates; full re-fetches from 2010 to fill gaps "
    syncExchangeRates(full: Boolean): ExchangeRatesSyncResult! @requiresAuth
  }

  " result of syncing fiat exchange rates from the Bank of Israel "
  type ExchangeRatesSyncResult {
    " first date fetched "
    fromDate: TimelessDate!
    " new dates stored "
    inserted: Int!
    " stored dates that had missing currencies filled "
    updated: Int!
    " stored rates that differ from the Bank of Israel's; they are kept, not overwritten "
    conflicts: [ExchangeRateSyncConflict!]!
    " true when another server instance was syncing "
    skipped: Boolean!
  }

  " a stored rate that differs from the Bank of Israel's "
  type ExchangeRateSyncConflict {
    date: TimelessDate!
    currency: Currency!
    stored: Float!
    fetched: Float!
  }

  " represent a financial amount in a specific currency "
  type ExchangeRates {
    " fiat currencies "
    aud: Float
    cad: Float
    eur: Float
    gbp: Float
    ils: Float
    jpy: Float
    sek: Float
    usd: Float
    " crypto currencies "
    eth: Float
    grt: Float
    usdc: Float
    date: TimelessDate!
  }

  " represent exchange rate between two currencies "
  type ConversionRate {
    from: Currency!
    to: Currency!
    rate: Float!
  }

  extend type FinancialCharge {
    exchangeRates: ExchangeRates
  }

  extend type ConversionCharge {
    eventRate: ConversionRate
    officialRate: ConversionRate
  }

  extend interface Transaction {
    debitExchangeRates: ExchangeRates
    eventExchangeRates: ExchangeRates
    cryptoExchangeRate: ConversionRate
  }

  extend type CommonTransaction {
    debitExchangeRates: ExchangeRates
    eventExchangeRates: ExchangeRates
    cryptoExchangeRate: ConversionRate
  }

  extend type ConversionTransaction {
    debitExchangeRates: ExchangeRates
    eventExchangeRates: ExchangeRates
    cryptoExchangeRate: ConversionRate
  }
`;
