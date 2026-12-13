import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Annual revenue report: a business's revenue of one year broken down by the customer's country, then by customer, then by ledger record. The revenue is exactly the Revenue line of profitAndLossReport (ledger records by invoice date on accounts with sort code 800 or 810, VAT excluded), so the totals reconcile with it. Each amount is given in ILS and converted to USD. Revenue that cannot be attributed to a single customer is listed apart "
    annualRevenueReport(filters: AnnualRevenueReportFilter!): AnnualRevenueReport!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " a year's revenue by customer country and customer "
  type AnnualRevenueReport {
    id: ID!
    year: Int!
    " revenue per customer country, in order of first appearance (not sorted by amount) "
    countries: [AnnualRevenueReportCountry!]!
    " revenue records with no customer attributed: not part of any country or client above "
    unattributedRecords: [AnnualRevenueReportClientRecord!]!
    " total of the unattributed records, in the local currency. The report total is the sum of the countries' revenueLocal plus this, and equals the Profit and Loss revenue "
    unattributedRevenueLocal: FinancialAmount!
    " total of the unattributed records, in the default foreign currency. The report total is the sum of the countries' revenueDefaultForeign plus this "
    unattributedRevenueDefaultForeign: FinancialAmount!
  }

  " the year's revenue from the customers of one country "
  type AnnualRevenueReportCountry {
    id: ID!
    " the country code of the customers "
    code: String!
    " the country name; the code when the country is unknown "
    name: String!
    " revenue from the country, in ILS "
    revenueLocal: FinancialAmount!
    " revenue from the country, in USD "
    revenueDefaultForeign: FinancialAmount!
    " the country's customers that had revenue in the year "
    clients: [AnnualRevenueReportCountryClient!]!
  }

  " the year's revenue from one customer "
  type AnnualRevenueReportCountryClient {
    id: ID!
    " the customer's business name; empty when the business is not found "
    name: String!
    " revenue from the customer, in ILS "
    revenueLocal: FinancialAmount!
    " revenue from the customer, in USD "
    revenueDefaultForeign: FinancialAmount!
    " the ledger records that make up the customer's revenue "
    records: [AnnualRevenueReportClientRecord!]!
  }

  " the revenue of one ledger record: credit positive, debit negative (a credit note is negative), VAT excluded "
  type AnnualRevenueReportClientRecord {
    id: ID!
    " the charge the ledger record belongs to "
    chargeId: UUID!
    " the ledger record's invoice date "
    date: TimelessDate!
    " the ledger record's description "
    description: String
    " the ledger record's reference, such as an invoice number "
    reference: String
    " the revenue in ILS: the amount that reconciles with the Profit and Loss report "
    revenueLocal: FinancialAmount!
    " the revenue in USD, converted at the rate of the record's date; 0 when no exchange rate is stored for that date "
    revenueDefaultForeign: FinancialAmount!
    " the revenue in the ledger record's own currency "
    revenueOriginal: FinancialAmount!
  }

  " which year and business the annual revenue report covers "
  input AnnualRevenueReportFilter {
    " the tax year: ledger records with an invoice date from 1 January to 31 December. Not validated; a year without records gives an empty report "
    year: Int!
    " the business to report for, which must be within your read scope and have an admin context; the request's business when omitted "
    adminBusinessId: UUID
  }
`;
