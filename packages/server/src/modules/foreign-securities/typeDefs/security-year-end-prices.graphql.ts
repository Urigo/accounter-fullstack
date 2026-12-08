import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The active business's Marketable securities held at the end of the year, with their 31/12 prices: what the year-end securities fair value charge measures "
    securitiesYearEndPrices(year: Int!): SecuritiesYearEndPrices! @requiresAuth
  }

  extend type Mutation {
    " Set or remove the 31/12 prices of several of the active business's securities at once, all or none. Regenerate the year's securities fair value charge to apply them "
    setSecuritiesYearEndPrices(
      year: Int!
      prices: [SecurityYearEndPriceInput!]!
    ): SecuritiesYearEndPrices!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " A security's 31/12 price to set "
  input SecurityYearEndPriceInput {
    securityId: UUID!
    " The price per unit; null removes the security's price for the date "
    price: Float
    " The currency of the price: the holding's currency, or the fair value charge rejects it "
    currency: Currency!
  }

  " The Marketable securities held at the end of a year. Long-Term Investments securities stay at cost and are not listed "
  type SecuritiesYearEndPrices {
    year: Int!
    " 31/12 of the year: the date the prices are for "
    date: TimelessDate!
    holdings: [SecurityYearEndHolding!]!
  }

  " A Marketable security held at the end of a year "
  type SecurityYearEndHolding {
    " The security's business id "
    id: UUID!
    security: SecurityBusiness!
    " Units held at the end of the date; null when they are not known "
    units: Float
    " The currency the holding was paid in, which its price is entered in; null when not known "
    currency: Currency
    " FIFO cost of the units held; null when not known "
    cost: FinancialAmount
    " The price per unit set for the date "
    price: FinancialAmount
    " Units × price; null without a price "
    fairValue: FinancialAmount
    " Why the holding cannot be measured whatever its price; null when it can "
    issue: String
  }
`;
