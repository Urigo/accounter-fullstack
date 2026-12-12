import { gql } from 'graphql-modules';

export default gql`
  # ── Poalim Security Balances ────────────────────────────────────────────────

  " One securities account's holdings as the bank reports them at one moment: the account's full list, so a holding left out of it is no longer held "
  input PoalimSecurityBalancesAccountInput {
    bankNumber: Int!
    branchNumber: Int!
    accountNumber: Int!
    " When the account was scraped; at most an hour ahead of the server's clock. Its calendar day in the server's tenant timezone is the day the balances are stored for. A later scrape of the same day replaces an earlier one; an item no newer than the day's latest stored scrape (the same scrapedAt included, whatever it lists) is skipped whole "
    scrapedAt: DateTime!
    " Every holding the bank lists for the account at scrapedAt (View.Account.AccountPosition.Balance), one per security key and sub-account. A holding stored earlier the same day and missing here is kept with zero units (and its morning units); an empty list means the account holds nothing. A holding repeated verbatim is stored once; one listed twice with different figures refuses the upload "
    balances: [PoalimSecurityBalanceInput!]!
  }

  " One holding of a Poalim securities account, with the bank's own figures for it "
  input PoalimSecurityBalanceInput {
    " The bank's security key (Balance.EquityNumber), the same key securities and their executions carry; trimmed, and refused when blank "
    securityKey: String!
    " Units held at scrape time (Balance.OnlineNV); may be fractional "
    units: Float!
    " Units held at the start of the day (Balance.MorningNV) "
    morningUnits: Float
    " Current price in the security's own price units, which may be cents, agorot or percent of face value (Balance.LastRate) "
    lastRate: Float
    " Previous close, in the same price units (Balance.BaseRate) "
    baseRate: Float
    " Value of the holding in its currency (Balance.OnlineVL) "
    value: Float
    " Value of the holding in shekels (Balance.OnlineNisVL) "
    valueIls: Float
    " The bank's split-adjusted average cost per unit, in the price units (Balance.AveragePrice) "
    averagePrice: Float
    " The bank's total cost of the holding (Balance.AveragePriceVL) "
    averagePriceValue: Float
    " The holding's currency code as the bank spells it, e.g. USD (Balance.CurrencyCode) "
    currencyCode: String
    " TA for a Tel Aviv security, FN for a foreign one (Balance.Source) "
    source: String
    " The sub-account the holding is in (Balance.SubAccount); with the security key it identifies the holding. Trimmed; empty or blank means none "
    subAccount: String
    " Quote delay in minutes (Balance.DelayInMin) "
    delayInMin: Int
  }

  " What a balances upload did, in holdings "
  type PoalimSecurityBalancesUploadResult {
    " Holdings stored for a day they had no row for yet "
    inserted: Int!
    " Holdings whose row of the day was replaced by this newer scrape "
    updated: Int!
    " Holdings of account items that were skipped because the day already has the same scrape or a newer one (an item with the same scrapedAt is skipped even when it lists something else), plus holdings the upsert left as stored "
    unchanged: Int!
    " Holdings of the day this newer scrape no longer lists that were listed until now, now stored with zero units and value. Their morning units stay, since the holding was there at the start of the day. One an earlier scrape already left out is not counted again "
    zeroed: Int!
  }

  extend type Mutation {
    " Store the bank's own per-holding figures of Poalim securities accounts, one row per holding per day, keeping the day's latest scrape. Each account item is that account's full list "
    uploadPoalimSecurityBalances(
      accounts: [PoalimSecurityBalancesAccountInput!]!
    ): PoalimSecurityBalancesUploadResult! @requiresRole(role: "scraper")
  }
`;
