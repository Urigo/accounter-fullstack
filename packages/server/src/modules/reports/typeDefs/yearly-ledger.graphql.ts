import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Yearly ledger report (כרטסת, the general ledger account cards) of the request's business: for every account, business or tax category, that has an opening balance or a ledger record with an invoice date in the year, its opening balance, the year's movements with a running balance, and the closing balance. An account with an opening balance and no movement in the year has a card of its own with no records, so the openings of all the cards add up to zero. Amounts are in the local currency, credit positive and debit negative. Fails when a ledger record of the year is not balanced or fills all four account slots "
    yearlyLedgerReport(
      " the calendar year: invoice dates from 1 January to 31 December "
      year: Int!
    ): YearlyLedgerReport! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " the ledger cards of one year, an entry per account "
  type YearlyLedgerReport {
    id: ID!
    year: Int!
    " the accounts with an opening balance or movements in the year, sorted by sort code, then by name "
    financialEntitiesInfo: [YearlyLedgerReportFinancialEntityInfo!]!
  }

  " the ledger card of one account for the year, in local currency "
  type YearlyLedgerReportFinancialEntityInfo {
    " the account: a business or a tax category "
    entity: FinancialEntity!
    " the account's balance (credit minus debit) from the business's ledger records with an invoice date before 1 January of the year, 31 December of the previous year included "
    openingBalance: FinancialAmount!
    " sum of the year's credit movements, as a positive amount "
    totalCredit: FinancialAmount!
    " sum of the year's debit movements, as a positive amount "
    totalDebit: FinancialAmount!
    " the running balance after the year's last movement, or the opening balance when the account has no movement in the year "
    closingBalance: FinancialAmount!
    " the year's movements on the account, ordered by invoice date, then by ID "
    records: [SingleSidedLedgerRecord!]!
  }

  " one side of a ledger record, as a movement on one account's card "
  type SingleSidedLedgerRecord {
    " the ledger record ID followed by the slot: -debit1, -debit2, -credit1 or -credit2 "
    id: ID!
    " the movement in local currency: positive when the account is credited, negative when it is debited "
    amount: FinancialAmount!
    " the accrual date of the ledger record; the report is cut by it "
    invoiceDate: TimelessDate!
    " the settlement date of the ledger record "
    valueDate: TimelessDate!
    " the ledger record's description "
    description: String
    " the ledger record's reference, such as an invoice number "
    reference: String
    " the first account on the opposite side of the ledger record, when there is one "
    counterParty: FinancialEntity
    " the account's balance after this movement, starting from the opening balance, in local currency "
    balance: Float!
  }
`;
