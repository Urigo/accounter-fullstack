import { gql } from 'graphql-modules';

export default gql`
  extend type SecurityPosition {
    " The bank's own figures for this holding, one per account: the latest day the bank was scraped for it. Only the account the position was narrowed to, when it was. Empty when the bank's balances were never scraped for it "
    bankBalances: [SecurityBankBalance!]!
    " Whether the units the bank reports equal the units the executions add up to, in every account of bankBalances; null when the bank reported nothing for this holding. A false here means an execution is missing or misread, such as a split booked in an unusual way "
    bankUnitsMatch: Boolean
  }

  " The bank's own figures for a holding in one account on one day, compared with the units the account's executions add up to by then "
  type SecurityBankBalance {
    " The security business and the account "
    id: ID!
    " The bank account the figures are for; null when no bank financial account stands for it "
    account: FinancialAccount
    " The day the figures are for: the account's latest scraped day "
    asOfDate: TimelessDate!
    " When the figures were scraped; null when the holding is no longer listed "
    scrapedAt: DateTime
    " False when the bank no longer lists the holding on the account's latest scraped day: it was sold, and the bank holds none "
    listed: Boolean!
    " Units the bank reports held at the time of the scrape; 0 when no longer listed "
    units: Float!
    " Units the bank reports held at the start of asOfDate "
    morningUnits: Float
    " The bank's latest price, in the security's own price units, which may be cents, agorot or percent of face value rather than its currency; null when several keys of the security contribute "
    lastRate: Float
    " The bank's split-adjusted average cost per unit, in the same price units as lastRate; null when several keys of the security contribute "
    averagePrice: Float
    " Value of the holding in its currency; null when the bank did not report it or its currency is not one Accounter knows "
    value: FinancialAmount
    " Value of the holding in shekels "
    valueIls: FinancialAmount
    " The bank's total cost of the holding, in its currency; null when not reported or the currency is unknown "
    averagePriceValue: FinancialAmount
    " The holding's currency code as the bank spells it "
    currencyCode: String
    " Units the account's executions add up to: before asOfDate when morningUnits is reported, otherwise through asOfDate "
    derivedQuantity: Float!
    " Whether the bank's units (morningUnits when reported, otherwise units) equal derivedQuantity, within 0.0001 units "
    unitsMatch: Boolean!
  }
`;
