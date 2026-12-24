import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Excel file (.xlsx) of the yearly ledger report (כרטסת, general ledger) of the request's business, to send to an accountant or a tax consultant. Sheets: every movement of the year with its account ID, sort code, all its counter accounts, foreign amount, charge ID and ledger record ID; the accounts with opening balance, debit, credit and closing balance; and the journal entries of the financial charges (year-end adjusting entries). For the figures themselves use yearlyLedgerReport "
    yearlyLedgerReportXlsx(
      " the calendar year: invoice dates from 1 January to 31 December "
      year: Int!
    ): ReportXlsxFile! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Excel file (.xlsx) of the profit and loss report (דוח רווח והפסד) of the request's business: the report's lines, and the accounts behind each line with their sort codes, with a column per year. For the figures themselves use profitAndLossReport "
    profitAndLossReportXlsx(
      " the tax year to report; from 2000 up to the current year, otherwise the query fails with Invalid year "
      reportYear: Int!
      " years to compare with, same limits; pass an empty list for none. A year equal to reportYear is dropped "
      referenceYears: [Int!]!
    ): ReportXlsxFile! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Excel file (.xlsx) of the tax adjustment report (דוח התאמה לצורכי מס) of the request's business: the report's lines, and the accounts behind each line with their sort codes, with a column per year. For the figures themselves use taxReport "
    taxReportXlsx(
      " the tax year to report; from 2000 up to the current year, otherwise the query fails with Invalid year "
      reportYear: Int!
      " years to compare with, same limits; pass an empty list for none. A year equal to reportYear is dropped "
      referenceYears: [Int!]!
    ): ReportXlsxFile! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Excel file (.xlsx) of the yearly salary cost per employee (עלות שכר, employer cost) of the request's business: for each employee the year's gross salary by component, the employer's national insurance, pension, severance and training fund, the total cost, the months and the part of a full-time position; and the same by month. Built from the salary records (salaryRecordsByDates) "
    salaryCostReportXlsx(" the calendar year of the salary months " year: Int!): ReportXlsxFile!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Excel file (.xlsx) of a saved dynamic report for a period, as a composition paper (נייר הרכב) of a financial statement: every heading with its total and every account under it with its ID, sort code and 6111 code, and a second sheet with the accounts that have a balance in the period but are missing from the report, with their total (for a profit and loss report, the balance sheet accounts come after its own, apart). Fails when no template has that name "
    dynamicReportXlsx(
      " the template's exact name, unique within the business "
      name: String!
      " first invoice date of the period "
      fromDate: TimelessDate!
      " last invoice date of the period, included "
      toDate: TimelessDate!
      " the business whose ledger to sum, when it is not the request's business "
      ownerId: UUID
    ): ReportXlsxFile! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " a report as an Excel workbook, ready to download "
  type ReportXlsxFile {
    id: ID!
    " suggested file name, with the .xlsx extension "
    fileName: String!
    " the file's media type "
    mimeType: String!
    " the file's bytes in base64 "
    encodedContent: String!
  }
`;
