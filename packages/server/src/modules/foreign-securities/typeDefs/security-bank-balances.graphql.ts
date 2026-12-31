import { gql } from 'graphql-modules';

export default gql`
  extend type SecurityPosition {
    " The bank's own figures for this holding, one per account: each account's latest scraped day. Covers the accounts the bank listed the holding in and the accounts it was traded in that were scraped on or after its first execution there (only for a security known by a Poalim key); only the account the position was narrowed to, when it was. An account not scraped since is left out "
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
    " When the figures were scraped; null when the holding is no longer listed and has no figures of that day "
    scrapedAt: DateTime
    " False when the account's latest scrape does not list the holding, also when an earlier scrape of the same day did: the bank holds none of it there "
    listed: Boolean!
    " Units the bank reports held at the time of the scrape; 0 when no longer listed "
    units: Float!
    " Units the bank reports held at the start of asOfDate, including sub-accounts a later scrape of the day no longer lists; null when no longer listed "
    morningUnits: Float
    " The bank's latest price, in the security's own price units, which may be cents, agorot or percent of face value rather than its currency; null when the holding's rows (several keys or sub-accounts) give different prices "
    lastRate: Float
    " The bank's split-adjusted average cost per unit, in the same price units as lastRate; null when the holding's rows (several keys or sub-accounts) give different ones "
    averagePrice: Float
    " Value of the holding in its currency; null when the bank did not report it or its currency is not one Accounter knows "
    value: FinancialAmount
    " Value of the holding in shekels "
    valueIls: FinancialAmount
    " The bank's total cost of the holding, in its currency; null when not reported or the currency is unknown "
    averagePriceValue: FinancialAmount
    " The holding's currency code as the bank spells it "
    currencyCode: String
    " Units the account's executions add up to. With morningUnits: those before asOfDate, or, when that is what matches, those plus the transfers and stock distributions dated asOfDate (a split booked on the day may already be in the morning units). Without, and for a holding no longer listed: those through asOfDate. An unlisted holding's start-of-day units are not known, so a sale on asOfDate matches once its execution is ingested "
    derivedQuantity: Float!
    " Whether the bank's units (morningUnits when reported for a listed holding, otherwise units) equal derivedQuantity, within 0.0001 units "
    unitsMatch: Boolean!
  }
`;
