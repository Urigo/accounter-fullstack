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
    " rule: R&D expenses should be at least 7% of total income "
    rndRelativeToIncome: CorporateTaxRule!
    " expenses on the admin context's local development tax category, as a positive amount "
    localDevelopmentExpenses: FinancialAmount!
    " rule: local development expenses should be less than 10% of R&D expenses "
    localDevelopmentRelativeToRnd: CorporateTaxRule!
    " expenses on the admin context's foreign development tax category, as a positive amount "
    foreignDevelopmentExpenses: FinancialAmount!
    " rule: foreign development expenses should be less than 10% of R&D expenses "
    foreignDevelopmentRelativeToRnd: CorporateTaxRule!
    " R&D business trip expenses as a positive amount: sort code 921 "
    businessTripRndExpenses: FinancialAmount!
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
`;
