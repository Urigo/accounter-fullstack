import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Balance per financial entity (business or tax category) computed from ledger records: total credit, total debit and their difference in the local currency, plus a breakdown per foreign currency. One row per entity that appears on a ledger record matching the filters; not paginated. Use it for supplier and customer balances or a trial-balance style view; use businessTransactionsFromLedgerRecords for the individual lines. Returns CommonError when the data cannot be loaded. "
    businessTransactionsSumFromLedgerRecords(
      " omit to sum every ledger record the caller can see "
      filters: BusinessTransactionsFilter
    ): BusinessTransactionsSumFromLedgerRecordsResult! @requiresAuth
    " The ledger lines of financial entities, like an account statement: one row per ledger record side, credit positive and debit negative, grouped by charge. An entity is a business or a tax category, and each row carries the amount, the counter account and the charge; the amounts add up to credit minus debit. The rows are not in invoiceDate order: charges come by the earlier of their earliest document date and earliest transaction event date, oldest first (charges with neither last, ties by charge id), and the rows of one charge by invoiceDate. Not paginated. Use businessTransactionsSumFromLedgerRecords for the totals. Returns CommonError when the data cannot be loaded. "
    businessTransactionsFromLedgerRecords(
      " omit to list every ledger record the caller can see "
      filters: BusinessTransactionsFilter
    ): BusinessTransactionsFromLedgerRecordsResult! @requiresAuth
  }

  " filters for businessTransactionsSumFromLedgerRecords and businessTransactionsFromLedgerRecords. Omitted fields don't filter "
  input BusinessTransactionsFilter {
    " report only these financial entities (businesses or tax categories), from the ledger records that name them "
    businessIDs: [UUID!]
    " only ledger records of charges owned by these businesses "
    ownerIds: [UUID!]
    " only businesses or only tax categories. In businessTransactionsFromLedgerRecords it has an effect only together with businessIDs "
    type: FinancialEntityType
    " first ledger invoice date to include, inclusive "
    fromDate: TimelessDate
    " last ledger invoice date to include, inclusive "
    toDate: TimelessDate
    " default true. False leaves out revaluation ledger records dated on toDate (today when toDate is omitted). Only businessTransactionsSumFromLedgerRecords honours it "
    includeRevaluation: Boolean
    " default false. Only businessTransactionsSumFromLedgerRecords honours it, and only together with fromDate: adds each account's opening balance at fromDate and closing balance at toDate, for a year-end trial balance. Balance-sheet accounts open at their balance from the records before fromDate, so an account with no movement in the period still gets a row. Profit and loss accounts (sort codes 800 to 999) open at zero, and their result from before fromDate is returned as priorYearsResult. Costs a second pass over every earlier ledger record "
    includeOpeningBalances: Boolean
  }

  " the two families of financial entity that can sit on a ledger record "
  enum FinancialEntityType {
    " a real party: a company, sole trader or individual "
    BUSINESS
    " a bookkeeping account: revenue, expense, VAT, reserves "
    TAX_CATEGORY
  }

  " result type for businessTransactionsSumFromLedgerRecords "
  union BusinessTransactionsSumFromLedgerRecordsResult =
    | BusinessTransactionsSumFromLedgerRecordsSuccessfulResult
    | CommonError

  " result type for businessTransactionsSumFromLedgerRecords" # eslint-disable-next-line @graphql-eslint/strict-id-in-types -- no current solution for this
  type BusinessTransactionsSumFromLedgerRecordsSuccessfulResult {
    " one entry per financial entity, in no particular order "
    businessTransactionsSum: [BusinessTransactionSum!]!
    " the retained earnings of the earlier periods: the result of the profit and loss accounts (sort codes 800 to 999) from before fromDate, credit minus debit, local currency. Their opening balances are zero, so this line keeps the trial balance balanced. Null unless includeOpeningBalances was set with fromDate "
    priorYearsResult: FinancialAmount
  }

  " ledger totals of one financial entity " # eslint-disable-next-line @graphql-eslint/strict-id-in-types -- no current solution for this
  type BusinessTransactionSum {
    " the business or tax category the totals belong to "
    business: FinancialEntity!
    " sum of the amounts on the credit side of its ledger records, local currency "
    credit: FinancialAmount!
    " sum of the amounts on the debit side of its ledger records, local currency "
    debit: FinancialAmount!
    " credit minus debit, local currency "
    total: FinancialAmount!
    " the balance at fromDate (credit minus debit, local currency): zero for profit and loss accounts. Null unless includeOpeningBalances was set with fromDate "
    openingBalance: FinancialAmount
    " the balance at toDate: openingBalance plus total (credit minus debit, local currency). Null unless includeOpeningBalances was set with fromDate "
    closingBalance: FinancialAmount
    " the same totals per foreign currency, for the currencies in which the entity has a credit or debit "
    foreignCurrenciesSum: [ForeignCurrencySum!]!
    " sha256 fingerprint of the ledger records behind this sum; changes when their money, dates or counterparties change "
    ledgerFingerprint: String!
  }

  " ledger totals of one financial entity in one foreign currency " # eslint-disable-next-line @graphql-eslint/strict-id-in-types -- no current solution for this
  type ForeignCurrencySum {
    " sum of the credit amounts in this currency "
    credit: FinancialAmount!
    " sum of the debit amounts in this currency "
    debit: FinancialAmount!
    " credit minus debit in this currency "
    total: FinancialAmount!
    currency: Currency!
  }

  " result type for businessTransactionsFromLedgerRecords "
  union BusinessTransactionsFromLedgerRecordsResult =
    | BusinessTransactionsFromLedgerRecordsSuccessfulResult
    | CommonError

  " result type for businessTransactionsFromLedgerRecords" # eslint-disable-next-line @graphql-eslint/strict-id-in-types -- no current solution for this
  type BusinessTransactionsFromLedgerRecordsSuccessfulResult {
    " one entry per ledger record side, grouped by charge and not in invoiceDate order. Charges come by the earlier of their earliest document date and earliest transaction event date, oldest first; charges with neither date come last, ties go by charge id, and the entries of one charge are in invoiceDate order "
    businessTransactions: [BusinessTransaction!]!
  }

  " one side of a ledger record, seen from the financial entity that sits on it " # eslint-disable-next-line @graphql-eslint/strict-id-in-types -- no current solution for this
  type BusinessTransaction {
    " amount in the local currency: positive when the entity is credited, negative when it is debited "
    amount: FinancialAmount!
    " the business or tax category this line belongs to "
    business: FinancialEntity!
    " the amount in the currency of the ledger record, with the same sign; 0 when the record carries no foreign amount "
    foreignAmount: FinancialAmount
    " invoice date of the ledger record "
    invoiceDate: TimelessDate!
    " first reference of the ledger record "
    reference: String
    " description of the ledger record "
    details: String
    " the financial entity on the opposite side of the ledger record; null when that side is empty "
    counterAccount: FinancialEntity
    " the charge the ledger record belongs to "
    chargeId: UUID!
  }
`;
