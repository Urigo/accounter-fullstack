import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Profit and loss report (דוח רווח והפסד, income statement) of the request's business for a tax year, with other years for comparison. Built from the ledger records whose invoice date is in the year, grouped by the sort code of each account: revenue, cost of sales, R&D, marketing, management and general, financial expenses, other income and tax. Amounts are in the local currency, credit minus debit: income is positive, expenses are negative. Each line can be drilled down by sort code, account and ledger record "
    profitAndLossReport(
      " the tax year to report; from 2000 up to the current year, otherwise the query fails with Invalid year "
      reportYear: Int!
      " years to compare with, same limits; pass an empty list for none. A year equal to reportYear is dropped "
      referenceYears: [Int!]!
    ): ProfitAndLossReport! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " profit and loss report of a year, with the comparison years "
  type ProfitAndLossReport {
    id: ID!
    " the requested report year "
    report: ProfitAndLossReportYear!
    " the comparison years "
    reference: [ProfitAndLossReportYear!]!
  }

  " profit and loss figures of a single year, in local currency. Income is positive and expenses are negative, so every subtotal is a plain sum of the lines above it "
  type ProfitAndLossReportYear {
    id: ID!
    year: Int!
    " revenue: accounts with sort code 800 or 810 "
    revenue: ReportCommentary!
    " cost of sales: sort codes 910, 911, 912 and 915 "
    costOfSales: ReportCommentary!
    " revenue plus cost of sales "
    grossProfit: FinancialAmount!

    " research and development expenses: sort codes 920 to 925, 930 and 931 "
    researchAndDevelopmentExpenses: ReportCommentary!
    " marketing expenses: sort codes 935 and 936 "
    marketingExpenses: ReportCommentary!
    " management and general expenses: sort codes 940 to 948 "
    managementAndGeneralExpenses: ReportCommentary!
    " gross profit plus the R&D, marketing and management and general expenses "
    operatingProfit: FinancialAmount!

    " financial expenses and income: sort codes 990, 991 and 992 "
    financialExpenses: ReportCommentary!
    " other income: sort code 995 "
    otherIncome: ReportCommentary!
    " operating profit plus financial expenses and other income "
    profitBeforeTax: FinancialAmount!

    " income tax as booked in the ledger: sort code 999 (negative for a tax expense). For the computed tax see taxReport "
    tax: FinancialAmount!
    " profit before tax plus tax "
    netProfit: FinancialAmount!
  }
`;
