import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The active business's Marketable securities held at the end of the year, with their 31/12 prices: what the year-end securities fair value charge measures "
    securitiesYearEndPrices(
      " The year whose 31/12 prices to list "
      year: Int!
    ): SecuritiesYearEndPrices! @requiresAuth
  }

  extend type Mutation {
    " Set or remove the 31/12 prices of several of the active business's securities at once, all or none. A security with no price set is measured at the bank's market price, when usable. Regenerate the year's securities fair value charge to apply them "
    setSecuritiesYearEndPrices(
      " The year whose 31/12 prices to set "
      year: Int!
      " The prices to set or remove; securities not listed keep theirs "
      prices: [SecurityYearEndPriceInput!]!
    ): SecuritiesYearEndPrices!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
  }

  " A security's 31/12 price to set "
  input SecurityYearEndPriceInput {
    " The security's business id "
    securityId: UUID!
    " The price per unit; null removes the security's price for the date "
    price: Float
    " The currency of the price: the holding's currency, or the fair value charge rejects it "
    currency: Currency!
  }

  " The Marketable securities held at the end of a year. Long-Term Investments securities stay at cost and are not listed "
  type SecuritiesYearEndPrices {
    " The year asked for "
    year: Int!
    " 31/12 of the year: the date the prices are for "
    date: TimelessDate!
    " The business's local currency (ILS for an Israeli business), which the fair value charge books in and fairValueLocal is in "
    localCurrency: Currency!
    " The Marketable securities held on the date, by name "
    holdings: [SecurityYearEndHolding!]!
  }

  " A Marketable security held at the end of a year "
  type SecurityYearEndHolding {
    " The security's business id "
    id: UUID!
    " The security "
    security: SecurityBusiness!
    " Units held at the end of the date; null when they are not known "
    units: Float
    " The currency the holding was paid in, which its price is entered in; null when not known "
    currency: Currency
    " FIFO cost of the units held; null when not known "
    cost: FinancialAmount
    " The price per unit set for the date by hand "
    price: FinancialAmount
    " The bank's market price per unit on or before the date, which the fair value charge uses when no price is set; null when a price is set, or the bank's cannot be used (see bankPriceIssue) "
    bankPrice: FinancialAmount
    " The trading day of bankPrice "
    bankPriceDate: TimelessDate
    " Why the bank's market price cannot stand for the year-end price (none, too old, a split may be missing from it, unknown currency); null when a price is set or the bank's is used "
    bankPriceIssue: String
    " Units × the price the charge measures at (the one set, else bankPrice); null without either "
    fairValue: FinancialAmount
    " The exchange rate of the holding currency to the local currency on the date (Bank of Israel's representative rate for ILS), which the fair value charge converts at; 1 for a holding in the local currency, null when the rate is not known "
    exchangeRate: Float
    " fairValue in the local currency, at exchangeRate: the value in shekels (ILS) a bank's year-end holdings statement shows; null without a fair value or a rate "
    fairValueLocal: FinancialAmount
    " Why the holding cannot be measured whatever its price; null when it can "
    issue: String
  }
`;
