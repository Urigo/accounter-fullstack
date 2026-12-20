import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Compliance of the request's business with the conditions of its corporate tax ruling, per year: R&D expenses as a share of income, and local and foreign development expenses as a share of R&D. Figures come from the ledger records by invoice date, in local currency, one entry per year in ascending order. A year without income or without R&D expenses makes a ratio undefined and the query fail "
    corporateTaxRulingComplianceReport(
      " the tax years to report, each from 2000 up to the current year, otherwise the query fails with Invalid year "
      years: [Int!]!
    ): [CorporateTaxRulingComplianceReport!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " the tax ruling compliance figures of one year, in local currency "
  type CorporateTaxRulingComplianceReport {
    id: ID!
    year: Int!
    " total income: accounts with sort codes 800 to 899, credit minus debit "
    totalIncome: FinancialAmount!
    " R&D expenses as a positive amount: sort codes 920 to 925, 930 and 931 "
    researchAndDevelopmentExpenses: FinancialAmount!
    " rule: R&D expenses as a share of total income, checked against the year's first R&D share condition (default: at least 7%) "
    rndRelativeToIncome: CorporateTaxRule!
    " expenses on the admin context's local development tax category, as a positive amount "
    localDevelopmentExpenses: FinancialAmount!
    " rule: local development subcontracting as a share of R&D expenses, checked against the year's first local subcontracting condition (default: under 10%). When the condition leaves out development area A, subcontractors in area A are left out of the share (not of localDevelopmentExpenses) "
    localDevelopmentRelativeToRnd: CorporateTaxRule!
    " expenses on the admin context's foreign development tax category, as a positive amount "
    foreignDevelopmentExpenses: FinancialAmount!
    " rule: foreign development expenses as a share of R&D expenses, checked against the year's first foreign subcontracting condition (default: under 10%) "
    foreignDevelopmentRelativeToRnd: CorporateTaxRule!
    " R&D business trip expenses as a positive amount: sort code 921 "
    businessTripRndExpenses: FinancialAmount!
    " true when no tax incentive regime in force that year sets conditions of the tax ruling, so the default conditions are checked: R&D at least 7% of income, local and foreign development subcontracting under 10% of R&D each "
    usesDefaultConditions: Boolean!
    " the conditions of the tax ruling checked for the year: those of the regimes in force (TaxIncentiveRegime.rulingConditions), or the defaults. Each lists the counterparties behind its figure, so the appendix filed with the return can be checked line by line "
    conditions: [CorporateTaxRulingConditionCheck!]!
    " the published development area A list the year's subcontractor areas are derived from (its years and source); null when no loaded list covers the year, so every Israeli subcontractor without an area set by hand is UNKNOWN "
    developmentAreaList: String
    " the same figures recomputed from a fresh ledger generation of the year's charges (nothing is saved). Slow: it regenerates the ledger of every charge of the year, so request it only when needed "
    differences: CorporateTaxRulingComplianceReportDifferences!
  }

  " Differences between the report info and the generated ledger suggested info. Each field holds the regenerated figure when it differs from the stored one, and is null when they agree "
  type CorporateTaxRulingComplianceReportDifferences {
    id: ID!
    totalIncome: FinancialAmount
    researchAndDevelopmentExpenses: FinancialAmount
    rndRelativeToIncome: CorporateTaxRule
    localDevelopmentExpenses: FinancialAmount
    localDevelopmentRelativeToRnd: CorporateTaxRule
    foreignDevelopmentExpenses: FinancialAmount
    foreignDevelopmentRelativeToRnd: CorporateTaxRule
    businessTripRndExpenses: FinancialAmount
  }

  " a condition of the tax ruling, checked for one year "
  type CorporateTaxRule {
    id: ID!
    " the condition, in English "
    rule: String!
    " whether the year's ratio meets the condition "
    isCompliant: Boolean!
    " the year's ratio "
    percentage: CorporateTaxRulePercentage!
  }

  " a ratio, as a number and as text " # eslint-disable-next-line @graphql-eslint/strict-id-in-types -- no current solution for this
  type CorporateTaxRulePercentage {
    " the ratio as a fraction: 0.07 is 7% "
    value: Float!
    " the ratio as a percentage with two decimals, such as 7.00% "
    formatted: String!
  }

  " a condition of the tax ruling checked for one year, with its base "
  type CorporateTaxRulingConditionCheck {
    id: ID!
    " the stored condition; null for a default one "
    conditionId: UUID
    " the regime the condition belongs to; null for a default one "
    regimeId: UUID
    kind: TaxRulingConditionKind!
    direction: TaxRulingConditionDirection!
    " the threshold in percent: 7 is 7% "
    thresholdPercent: Float!
    " local subcontracting only: whether subcontractors in development area A are left out of the numerator "
    excludeAreaA: Boolean!
    " the condition, in English "
    rule: String!
    " what is measured: R&D expenses, or the development subcontracting counted, as a positive amount "
    numerator: FinancialAmount!
    " what it is measured against: total income, or R&D expenses "
    denominator: FinancialAmount!
    " numerator over denominator; null when the denominator is zero "
    ratio: CorporateTaxRulePercentage
    " whether the ratio meets the condition; null when it cannot be decided: the denominator is zero, or lines are booked to the wrong development category (see undecidedReason) "
    isCompliant: Boolean
    " why isCompliant is null; null when it is not "
    undecidedReason: String
    " local subcontracting with excludeAreaA: the amount of the subcontractors in development area A, left out of the numerator; zero otherwise "
    excludedAreaAAmount: FinancialAmount!
    " how many counterparties of the base have an unknown development area (no city, a city the published list does not settle, no counterparty): they are counted in the numerator, so the check stays conservative "
    unknownAreaCount: Int!
    " the total amount of those counterparties: what could still move the ratio once their areas are known "
    unknownAreaAmount: FinancialAmount!
    " how many counterparties are booked to the wrong development category for where they are (abroad on the local category, in Israel on the foreign one) "
    misclassifiedCount: Int!
    " the total amount of those counterparties "
    misclassifiedAmount: FinancialAmount!
    " the counterparties behind the numerator, largest amount first "
    base: [CorporateTaxRulingBaseLine!]!
  }

  " where a subcontractor is, for a condition that leaves out development area A "
  enum SubcontractorDevelopmentArea {
    " in development area A "
    AREA_A
    " in Israel, outside development area A "
    OUTSIDE_AREA_A
    " outside Israel "
    ABROAD
    " cannot be told: no city, a city not in the locality register, a locality only part of which is in area A, or a year no published list covers "
    UNKNOWN
  }

  " how the development area of a subcontractor was found "
  enum SubcontractorDevelopmentAreaSource {
    " set by a person on the business, with a note (setBusinessDevelopmentArea) "
    OVERRIDE
    " derived from the business city and the published development area A list "
    CITY
    " derived from the business country "
    COUNTRY
    " not found "
    NONE
  }

  " one counterparty behind the figure of a tax ruling condition "
  type CorporateTaxRulingBaseLine {
    id: ID!
    " the counterparty (usually a business); null for amounts with no counterparty "
    counterpartyId: UUID
    " the counterparty name; null when there is none "
    counterpartyName: String
    " the counterparty's amount for the year, as a positive expense "
    amount: FinancialAmount!
    " the business city, as recorded "
    city: String
    " the business country code (ISO 3166-1 alpha-3) "
    country: String
    " local and foreign subcontracting: where the counterparty is; null for the R&D share of income "
    developmentArea: SubcontractorDevelopmentArea
    " how the development area was found; null with no development area "
    developmentAreaSource: SubcontractorDevelopmentAreaSource
    " the locality of the published list or register the city matched "
    matchedLocality: String
    " why the area is what it is: the note of an override, or why it is unknown "
    developmentAreaNote: String
    " who set the development area of the business, for an area set by a person (developmentAreaSource OVERRIDE) "
    developmentAreaSetBy: String
    " when the development area was set, for an area set by a person "
    developmentAreaSetAt: DateTime
    " set when the line is booked to the wrong development category for where the counterparty is "
    misclassification: TaxRulingLineMisclassification
    " whether the amount counts in the numerator (false for a development area A subcontractor left out) "
    inBase: Boolean!
  }

  " a line booked to the wrong development tax category "
  enum TaxRulingLineMisclassification {
    " the counterparty is abroad but the line is on the local development category "
    MOVE_TO_FOREIGN
    " the counterparty is in Israel but the line is on the foreign development category "
    MOVE_TO_LOCAL
  }
`;
