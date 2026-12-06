import { gql } from 'graphql-modules';

// The `@requiresAnyRole` role list below must match REPORT_901A_ROLES
// (resolvers/form-901a.resolver.ts), which also gates the caller's role in the requested business.
export default gql`
  extend type Query {
    " Form 901a (annual notice of an industrial preferred enterprise, s.18A of the Law for the Encouragement of Capital Investments, 1959): header, markets table and checks, computed from the books. Read-only. A year the owner's regimes do not require it for is still computed, with required = false "
    report901a(
      " The company to report for; the request's active business when omitted "
      ownerId: UUID
      " Tax year, 2011 or later and not after the current year "
      year: Int!
    ): Report901a! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " How serious an issue of form 901a is "
  enum Report901aIssueSeverity {
    " The form cannot be filed until it is resolved "
    ERROR
    " Should be reviewed before filing "
    WARNING
    " For information only "
    INFO
  }

  " A finding about form 901a: missing header data, revenue that cannot be placed on a market, a failed condition, a mismatch with another report "
  type Report901aIssue {
    id: ID!
    " Stable identifier of the rule, e.g. UNATTRIBUTED_REVENUE, COMPETITIVENESS_NOT_MET "
    code: String!
    severity: Report901aIssueSeverity!
    " English message for the user "
    message: String!
  }

  " What a row of the markets table is "
  enum Report901aRowKind {
    " Row 1: Israel. Always present, even at 0 "
    ISRAEL
    " Rows 2-5: a market other than Israel with more than 5% of the total sales "
    MARKET
    " Row 6: all the other markets, summed. Always present, even at 0 "
    OTHER_MARKETS
  }

  " One row of the markets table of form 901a. The total row (row 7) is Report901a.total "
  type Report901aRow {
    id: ID!
    kind: Report901aRowKind!
    " The market (today: the customer's country, ISO 3166-1 alpha-3); null for OTHER_MARKETS "
    countryCode: String
    " The market's name; null for OTHER_MARKETS "
    countryName: String
    " Revenue in whole shekels (סכום ההכנסות בש''ח) "
    revenue: FinancialIntAmount!
    " Share of all the enterprise's sales in percent, with 2 decimals (שיעור המכירות). The shares of the rows and of the unattributed revenue add up to exactly 100.00 "
    sharePercent: Float!
    " Inhabitants of the market, when known (a small curated list, mid-2023 estimates); null for OTHER_MARKETS and for an unknown market "
    population: Int
    " Whether the population is at or above the year's threshold (s.18A(c)(1)(c)); null when unknown, and for OTHER_MARKETS "
    meetsPopulationThreshold: Boolean
    " Whether the row's box (√) is ticked on the paper form. The form says to mark markets whose population is BELOW the threshold (the form's note reads: mark √ in markets with fewer than 12M inhabitants in 2011, 14M in 2012, 14M updated by 1.4% a year from 2013), so this is the opposite of meetsPopulationThreshold. Null for the ISRAEL row (it has no box), for OTHER_MARKETS and when the population is unknown (tick it by hand: see the issues) "
    markOnForm: Boolean
  }

  " The header of form 901a: the company and its enterprise "
  type Report901aHeader {
    id: ID!
    " Company name, in Hebrew when the business has a Hebrew name "
    companyName: String!
    " File number (מספר תיק): the business's tax ID (VAT / company number), as in forms 1214 and 6111 "
    taxFileNumber: String
    " The business address (Hebrew when available), with city "
    address: String
    " Activity domain (תחום הפעילות): the occupation description of the year's form 1214 profile "
    activityDomain: String
    " The tax assessing office (משרד השומה בו מתנהל התיק) of the admin business "
    assessingOffice: String
    " Date form 908 was filed (הוגש טופס 908); null is rendered as 'not required' / not filed "
    form908FiledOn: TimelessDate
    " Development area (אזור פיתוח): AREA_A is 'A', OTHER is 'other' "
    developmentArea: DevelopmentArea
  }

  " The competitiveness condition of s.18A(c)(1)(c): at least 25% of the sales go to a single market whose population meets the year's threshold "
  type Report901aCompetitiveness {
    id: ID!
    " Whether the condition is met. False, with an issue, when it is not or cannot be told because a large market's population is unknown "
    met: Boolean!
    " The market with the largest share among those whose population meets the threshold; null when no market with sales does "
    marketCode: String
    marketName: String
    " That market's share of the total sales in percent, with 2 decimals "
    share: Float
    " The share the condition requires, in percent (25) "
    requiredSharePercent: Float!
  }

  " Annual notice of an industrial preferred enterprise (form 901a) for one tax year. Amounts are in whole shekels "
  type Report901a {
    id: ID!
    " The company the report is for "
    owner: AdminBusiness!
    year: Int!
    " Whether the owner's regimes require form 901a for the year (an industrial preferred or special preferred enterprise in force). When false the figures are still computed, with an INFO issue "
    required: Boolean!
    header: Report901aHeader!
    " The markets table: Israel, then the individual markets (largest first), then the other markets. More than 4 individual markets are all returned, with a warning, although the form has 4 lines "
    rows: [Report901aRow!]!
    " Row 7, the total: all the year's revenue, equal to the Profit and Loss report's revenue line, including the unattributed revenue (the total's share is 100%) "
    total: FinancialIntAmount!
    " Revenue that has no customer or country, so it is on no row. Anything but 0 is an ERROR issue: the rows then add up to the total less this amount "
    unattributedRevenue: FinancialIntAmount!
    " Inhabitants a market needs for the year: 12M in 2011, 14M in 2012, 14M updated by 1.4% a year from 2013 (to verify against the figure the Tax Authority publishes) "
    populationThreshold: Int!
    competitiveness: Report901aCompetitiveness!
    " Findings, errors first. Includes the reasons the form cannot be filed yet "
    issues: [Report901aIssue!]!
  }
`;
