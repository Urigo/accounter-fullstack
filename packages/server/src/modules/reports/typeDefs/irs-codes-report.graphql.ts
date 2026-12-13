import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " ledger sums grouped by IRS code, then by financial entity, for ledger records within the period. Covers the request's business, by invoice date. The IRS code is the form 6111 line code of an account: its own, else the default of its sort code. Codes are returned ascending, with the group of accounts that have no code last "
    irsCodesReport(
      " first invoice date to include (YYYY-MM-DD) "
      fromDate: TimelessDate!
      " last invoice date to include (YYYY-MM-DD), inclusive; an earlier date than fromDate is an error "
      toDate: TimelessDate!
    ): [IrsCodeReportRecord!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " ledger sum of a single IRS code over a period "
  type IrsCodeReportRecord {
    id: ID!
    " null for the misc group (financial entities with no IRS code) "
    irsCode: Int
    " the name of the code in form 6111 (profit and loss or balance sheet); Misc for the group without a code, null for a code the form does not name "
    label: String
    " sum of credit minus debit local amounts "
    amount: FinancialAmount!
    " the accounts under the code, sorted by name, each with its sum and its ledger records "
    entities: [ReportCommentarySubRecord!]!
  }
`;
