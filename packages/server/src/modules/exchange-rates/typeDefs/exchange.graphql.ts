import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Exchange rates of every supported currency on one day, each as the value of one unit in the local currency. Fiat rates are the latest stored official rates on or before the date. A crypto rate that is not stored yet is fetched from an external price service and saved, so the first read of a day can be slow. "
    exchangeRates(
      " the day to read rates for (YYYY-MM-DD). Nullable in the schema but required: omitting it fails with Date is required "
      date: TimelessDate
    ): ExchangeRates @requiresAuth
    " fiat rates missing between two dates: currencies with no rate on a day other currencies have one "
    missingExchangeRates(fromDate: TimelessDate!, toDate: TimelessDate!): [MissingExchangeRate!]!
      @requiresAuth
  }

  extend type Mutation {
    " super-admin only: pull Bank of Israel exchange rates; full re-fetches the whole history (from 1948) "
    syncExchangeRates(full: Boolean): ExchangeRatesSyncResult! @requiresAuth
  }

  " result of syncing fiat exchange rates from the Bank of Israel "
  type ExchangeRatesSyncResult {
    " first date fetched "
    fromDate: TimelessDate!
    " new rates stored, one per date and currency "
    inserted: Int!
    " stored rates of another source (copied from the old table, uploaded) that the Bank of Israel's matched "
    confirmed: Int!
    " stored rates that differed from the Bank of Israel's and were replaced; the previous values are kept "
    revisions: [ExchangeRateRevision!]!
    " true when another server instance was syncing "
    skipped: Boolean!
    " always 0: a currency filled in on a stored date is a new rate, counted in inserted "
    updated: Int! @deprecated(reason: "counted in inserted")
    " always empty: a stored rate that differs from the Bank of Israel's is replaced and listed in revisions "
    conflicts: [ExchangeRateSyncConflict!]! @deprecated(reason: "use revisions")
  }

  " a stored rate that differs from the Bank of Israel's "
  type ExchangeRateSyncConflict {
    " the day of the rate "
    date: TimelessDate!
    " the currency of the rate "
    currency: Currency!
    " the rate stored in Accounter "
    stored: Float!
    " the rate the Bank of Israel published "
    fetched: Float!
  }

  " a stored rate the sync replaced with the Bank of Israel's "
  type ExchangeRateRevision {
    date: TimelessDate!
    " currency code, e.g. USD; not limited to the currencies Accounter books in "
    currency: String!
    previousRate: Float!
    " where the previous rate came from: BOI, LEGACY or UPLOAD "
    previousSource: String!
    rate: Float!
  }

  " a currency with no stored rate on a day other currencies have one "
  type MissingExchangeRate {
    date: TimelessDate!
    " currency code, e.g. CHF "
    currency: String!
  }

  " Exchange rates on one day: each field is the value of one unit of that currency. A fiat field is null when no official rates are stored on or before the day "
  type ExchangeRates {
    " value of one Australian dollar in ILS "
    aud: Float
    " value of one Canadian dollar in ILS "
    cad: Float
    " value of one euro in ILS "
    eur: Float
    " value of one British pound in ILS "
    gbp: Float
    " always 1 "
    ils: Float
    " value of one Japanese yen in ILS "
    jpy: Float
    " value of one Swedish krona in ILS "
    sek: Float
    " value of one US dollar in ILS "
    usd: Float
    " value of one ETH in the default local currency at the start of the day "
    eth: Float
    " value of one GRT in the default local currency at the start of the day "
    grt: Float
    " value of one USDC in the default local currency at the start of the day "
    usdc: Float
    " the day the rates are for "
    date: TimelessDate!
  }

  " represent exchange rate between two currencies "
  type ConversionRate {
    " the currency converted from "
    from: Currency!
    " the currency converted to "
    to: Currency!
    " value of one unit of the from currency in the to currency "
    rate: Float!
  }

  extend type FinancialCharge {
    " exchange rates on the charge date: its earliest transaction debit date, else its earliest document date, else its earliest ledger record date. Null when the charge has none of these "
    exchangeRates: ExchangeRates
  }

  extend type ConversionCharge {
    " the rate the bank reported on the conversion transactions, expressed like officialRate: units of the currency bought per unit of the currency sold (inverted when the bank quoted the pair the other way). Null when the bank reported none; fails when the two transactions report different rates "
    eventRate: ConversionRate
    " the stored official rate at the time of the conversion, from the currency sold (the negative, non-fee transaction) to the currency bought (the positive one): units of the currency bought per unit of the currency sold. Fails unless the charge has exactly one of each "
    officialRate: ConversionRate
  }

  extend interface Transaction {
    " exchange rates on the overridden debit date. Null unless the transaction has both a debit date and a debit date override, so it is null for most transactions; use eventExchangeRates or Query.exchangeRates with a date instead "
    debitExchangeRates: ExchangeRates
    " exchange rates on the event date of the transaction; null when it has no event date "
    eventExchangeRates: ExchangeRates
    " for a transaction in a crypto currency that has a debit timestamp: the rate from that currency to the fiat currency crypto amounts are converted to, at that timestamp. Null for every other transaction "
    cryptoExchangeRate: ConversionRate
  }

  extend type CommonTransaction {
    " exchange rates on the overridden debit date. Null unless the transaction has both a debit date and a debit date override, so it is null for most transactions; use eventExchangeRates or Query.exchangeRates with a date instead "
    debitExchangeRates: ExchangeRates
    " exchange rates on the event date of the transaction; null when it has no event date "
    eventExchangeRates: ExchangeRates
    " for a transaction in a crypto currency that has a debit timestamp: the rate from that currency to the fiat currency crypto amounts are converted to, at that timestamp. Null for every other transaction "
    cryptoExchangeRate: ConversionRate
  }

  extend type ConversionTransaction {
    " exchange rates on the overridden debit date. Null unless the transaction has both a debit date and a debit date override, so it is null for most transactions; use eventExchangeRates or Query.exchangeRates with a date instead "
    debitExchangeRates: ExchangeRates
    " exchange rates on the event date of the transaction; null when it has no event date "
    eventExchangeRates: ExchangeRates
    " for a transaction in a crypto currency that has a debit timestamp: the rate from that currency to the fiat currency crypto amounts are converted to, at that timestamp. Null for every other transaction "
    cryptoExchangeRate: ConversionRate
  }
`;
