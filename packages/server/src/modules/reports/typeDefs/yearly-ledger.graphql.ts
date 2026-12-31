import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Yearly ledger report (כרטסת, the general ledger account cards) of the request's business: for every account, business or tax category, that has an opening balance or a ledger record with an invoice date in the year, its opening balance, the year's movements with a running balance, and the closing balance. Balance-sheet accounts open at their balance from before the year; profit and loss accounts (sort codes 800 to 999) open at zero, and their result from the earlier years is one figure, priorYearsResult, as on the year-end trial balance: part of the opening balance of the retained earnings account's card when the business has one set (retainedEarningsAccount), a figure of its own otherwise. An account with an opening balance and no movement in the year has a card of its own with no records, so the openings of all the cards, plus priorYearsResult when it is on no card, add up to zero. Amounts are in the local currency, credit positive and debit negative. Fails when a ledger record of the year is not balanced or fills all four account slots "
    yearlyLedgerReport(
      " the calendar year: invoice dates from 1 January to 31 December "
      year: Int!
    ): YearlyLedgerReport! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " the ledger cards of one year, an entry per account "
  type YearlyLedgerReport {
    id: ID!
    year: Int!
    " the retained earnings of the earlier years: the result of the profit and loss accounts (sort codes 800 to 999) from the ledger records with an invoice date before 1 January of the year, credit minus debit, local currency. Those accounts open the year at zero, so this amount keeps the opening balances adding up to zero. When retainedEarningsAccount is set it is already part of that account's openingBalance and closingBalance, so do not add it again; otherwise it is a line of its own, which opens and closes the year at the same amount. Zero in the first year of the books. The same figure as priorYearsResult of the year-end trial balance (businessTransactionsSumFromLedgerRecords with includeOpeningBalances) "
    priorYearsResult: FinancialAmount!
    " the retained earnings account (יתרת עודפים) whose card opens with priorYearsResult: the account chosen in the business settings (retainedEarningsTaxCategory). Null when none is chosen or it has a profit and loss sort code; priorYearsResult is then a line of its own "
    retainedEarningsAccount: FinancialEntity
    " the accounts with an opening balance or movements in the year, sorted by sort code, then by name "
    financialEntitiesInfo: [YearlyLedgerReportFinancialEntityInfo!]!
  }

  " the ledger card of one account for the year, in local currency "
  type YearlyLedgerReportFinancialEntityInfo {
    " the account: a business or a tax category "
    entity: FinancialEntity!
    " the balance the account opens the year with (credit minus debit). A balance-sheet account, or one with no sort code: its balance from the business's ledger records with an invoice date before 1 January of the year, 31 December of the previous year included, which is its closing balance of the year before. The retained earnings account (retainedEarningsAccount): that balance plus priorYearsResult. A profit and loss account (sort codes 800 to 999): zero; its earlier balance is part of priorYearsResult "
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
