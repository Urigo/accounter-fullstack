import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " A company's yearly sales turnover of traded securities (מחזור מכירות ניירות ערך): the total proceeds of the year's sales and redemptions, which form 1214 reports in code 029. On the same basis as the semi-annual securities report (securitiesSemiAnnualReport): by trade date, at the Bank of Israel rate, before commissions. Sales of securities marked as Long-Term Investments (isTradable false) are left out, which the semi-annual report does not do. Computed on each call from the ingested securities executions; nothing is saved. Read issues before relying on it "
    securitiesAnnualTurnover(
      " the tax year, from 2000 up to the current year "
      year: Int!
      " The company to report for, which must be within your read scope; the request's business when omitted "
      businessId: UUID
    ): SecuritiesAnnualTurnover!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " A company's sales turnover of traded securities in a tax year, in whole shekels "
  type SecuritiesAnnualTurnover {
    id: ID!
    " the tax year "
    year: Int!
    " The turnover of January to June "
    firstHalf: FinancialIntAmount!
    " The turnover of July to December "
    secondHalf: FinancialIntAmount!
    " The year's turnover, before commissions: the two halves together. The computed amount of code 029 on form 1214 "
    total: FinancialIntAmount!
    " The commissions the bank charged on the year's sales and redemptions, for information: the turnover is before them. Null when they could not be worked out "
    saleCommissions: FinancialIntAmount
    " How many sales and redemptions the turnover counts "
    saleCount: Int!
    " What the turnover or the commissions leave out or may have missed, such as sales of securities marked as not traded, the rest of a year that has not ended or an account not read to its end, and where the year differs from the half-year reports "
    issues: [SecuritiesSemiAnnualIssue!]!
  }
`;
