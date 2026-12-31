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
    " only ledger records of charges owned by these businesses. When omitted, every business the caller can read; but a trial balance (includeOpeningBalances with fromDate, or afterIncomeTransfer) then covers the active business of the request alone, as yearlyLedgerReport does "
    ownerIds: [UUID!]
    " only businesses or only tax categories. In businessTransactionsFromLedgerRecords it has an effect only together with businessIDs "
    type: FinancialEntityType
    " first ledger invoice date to include, inclusive "
    fromDate: TimelessDate
    " last ledger invoice date to include, inclusive "
    toDate: TimelessDate
    " default true. False leaves out revaluation ledger records dated on toDate (today when toDate is omitted). Only businessTransactionsSumFromLedgerRecords honours it "
    includeRevaluation: Boolean
    " default false. Only businessTransactionsSumFromLedgerRecords honours it, and only together with fromDate: adds each account's opening balance at fromDate and closing balance at toDate, for a year-end trial balance. Balance-sheet accounts open at their balance from the records before fromDate, so an account with no movement in the period still gets a row. Profit and loss accounts (sort codes 800 to 999 in the year of toDate, see sortCode) open at zero, and their result from before fromDate is returned as priorYearsResult. Costs a second pass over every earlier ledger record "
    includeOpeningBalances: Boolean
    " default false: the trial balance before the income transfer (העברת הכנסות), where profit and loss accounts show the period's balances. True gives the trial balance after it. Only businessTransactionsSumFromLedgerRecords honours it. Nothing is posted in the ledger: every profit and loss account (sort codes 800 to 999 in the year of toDate, see sortCode) is closed to zero by a movement opposite to its balance of the period, added to its debit or credit, and the period's result is credited to the retained earnings account (debited in a loss), so total debits still equal total credits. The transfer is in the local currency only: foreignCurrenciesSum keeps the period's own movement. The result is returned as periodResult "
    afterIncomeTransfer: Boolean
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

  " result type for businessTransactionsSumFromLedgerRecords"
  type BusinessTransactionsSumFromLedgerRecordsSuccessfulResult {
    " one entry per financial entity, in no particular order "
    businessTransactionsSum: [BusinessTransactionSum!]!
    " the retained earnings of the earlier periods: the result of the profit and loss accounts (sort codes 800 to 999) from before fromDate, credit minus debit, local currency. Their opening balances are zero, so this amount keeps the trial balance balanced. When retainedEarningsAccount is set it is already part of that account's openingBalance and closingBalance, so do not add it again; otherwise it is a line of its own. Null unless includeOpeningBalances was set with fromDate "
    priorYearsResult: FinancialAmount
    " the result of the period that the income transfer moved from the profit and loss accounts to retained earnings: profit positive, loss negative, local currency. When retainedEarningsAccount is set it is already in that account's credit (debit in a loss), total and closingBalance, so do not add it again; otherwise it is a line of its own. Null unless afterIncomeTransfer was set "
    periodResult: FinancialAmount
    " the retained earnings account (יתרת עודפים) of the business, when its row carries priorYearsResult and periodResult: the account chosen in the business settings (retainedEarningsTaxCategory). Null when neither amount was asked for, when no account is chosen or it has a profit and loss sort code, when the records summed are not those of that one business (ownerIds names several businesses, or one whose settings cannot be read), and when businessIDs or type narrow the report to some accounts; the amounts are then lines of their own "
    retainedEarningsAccount: FinancialEntity
  }

  " ledger totals of one financial entity "
  type BusinessTransactionSum {
    " the business or tax category the totals belong to "
    business: FinancialEntity!
    " sum of the amounts on the credit side of its ledger records, local currency. With afterIncomeTransfer it includes the computed transfer "
    credit: FinancialAmount!
    " sum of the amounts on the debit side of its ledger records, local currency. With afterIncomeTransfer it includes the computed transfer "
    debit: FinancialAmount!
    " credit minus debit, local currency. With afterIncomeTransfer it is zero for a profit and loss account "
    total: FinancialAmount!
    " the balance at fromDate (credit minus debit, local currency): zero for profit and loss accounts, and for the retained earnings account (retainedEarningsAccount) its own balance plus priorYearsResult. Null unless includeOpeningBalances was set with fromDate "
    openingBalance: FinancialAmount
    " the balance at toDate: openingBalance plus total (credit minus debit, local currency). Null unless includeOpeningBalances was set with fromDate "
    closingBalance: FinancialAmount
    " the same totals per foreign currency, for the currencies in which the entity has a credit or debit, or an opening balance when includeOpeningBalances was set with fromDate "
    foreignCurrenciesSum: [ForeignCurrencySum!]!
    " sha256 fingerprint of the ledger records behind this sum; changes when their money, dates or counterparties change "
    ledgerFingerprint: String!
  }

  " ledger totals of one financial entity in one foreign currency "
  type ForeignCurrencySum {
    " sum of the credit amounts in this currency "
    credit: FinancialAmount!
    " sum of the debit amounts in this currency "
    debit: FinancialAmount!
    " credit minus debit in this currency "
    total: FinancialAmount!
    " the balance at fromDate in this currency (credit minus debit): zero for a profit and loss account. priorYearsResult is in the local currency only and is not part of it. Null unless includeOpeningBalances was set with fromDate "
    openingBalance: FinancialAmount
    " the balance at toDate in this currency: openingBalance plus total. Null unless includeOpeningBalances was set with fromDate, and with afterIncomeTransfer null for a profit and loss account: it is closed, by a transfer in the local currency only "
    closingBalance: FinancialAmount
    currency: Currency!
  }

  " result type for businessTransactionsFromLedgerRecords "
  union BusinessTransactionsFromLedgerRecordsResult =
    | BusinessTransactionsFromLedgerRecordsSuccessfulResult
    | CommonError

  " result type for businessTransactionsFromLedgerRecords"
  type BusinessTransactionsFromLedgerRecordsSuccessfulResult {
    " one entry per ledger record side, grouped by charge and not in invoiceDate order. Charges come by the earlier of their earliest document date and earliest transaction event date, oldest first; charges with neither date come last, ties go by charge id, and the entries of one charge are in invoiceDate order "
    businessTransactions: [BusinessTransaction!]!
    " the balance the account opens the period with, for an account card (credit minus debit, local currency), from the ledger records dated before fromDate. A balance sheet account, or one with no sort code: its balance before fromDate. A profit and loss account (sort codes 800 to 999 in the year of toDate, or this year when toDate is omitted): what it accumulated since 1 January of fromDate's year, so zero when fromDate is 1 January. The retained earnings account of the business settings: its own balance plus the result of the profit and loss accounts of the earlier years. Null unless the filters name exactly one account in businessIDs and a fromDate, and the movements belong to one business: ownerIds names one, or is omitted while the caller can read only one. Computed only when selected "
    openingBalance: FinancialAmount
  }

  " one side of a ledger record, seen from the financial entity that sits on it "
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
