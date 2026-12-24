import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The balance report: cash in, cash out, the net and the running net of one business per month, quarter or year, in USD. Counts bank and card transactions by their debit date, leaving out moves between the business's own accounts. Works on transactions, not on the ledger. The transactions behind one period: balanceReportTransactions with the same filters and the period's own dates "
    balanceReport(filters: BalanceReportFilters!): BalanceReport!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " The transactions a balance report counts under the same filters, largest USD amount first (in or out). For one period, pass its fromDate and toDate. Not paginated "
    balanceReportTransactions(filters: BalanceReportFilters!): [Transaction!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " The rows behind the balance report (cash flow by month): every bank and card transaction of one business whose debit date falls in the range, with its amount also converted to USD so that currencies can be summed. Returns all matching rows at once (no pagination), ordered by amount ascending, so the largest outflows come first. Works on transactions, not on the ledger: for balances per counterparty from ledger records use businessTransactionsSumFromLedgerRecords "
    transactionsForBalanceReport(
      " first debit date to include (YYYY-MM-DD) "
      fromDate: TimelessDate!
      " last debit date to include (YYYY-MM-DD), inclusive "
      toDate: TimelessDate!
      " the business whose transactions to report, which must be within your read scope; the request's business when omitted "
      ownerId: UUID
    ): [BalanceTransactions!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " which transactions a balance report counts, and how it groups them "
  input BalanceReportFilters {
    " first debit date to include (YYYY-MM-DD) "
    fromDate: TimelessDate!
    " last debit date to include (YYYY-MM-DD), inclusive "
    toDate: TimelessDate!
    " the business to report on, which must be within your read scope; the request's business when omitted "
    ownerId: UUID
    " the length of one period; a month when omitted. Has no effect on balanceReportTransactions "
    period: BalanceReportPeriodLength
    " count moves between the business's own accounts too (default false). Their fee lines are always counted "
    includeInternalTransfers: Boolean
    " the counterparties that stand for the business's own accounts, in place of the ones from its settings "
    internalBusinessIds: [UUID!]
    " only transactions with one of these counterparties "
    includedCounterparties: [UUID!]
    " leave out transactions with one of these counterparties. Ignored when includedCounterparties is set "
    excludedCounterparties: [UUID!]
    " only transactions whose charge has one of these tags "
    includedTags: [UUID!]
    " leave out transactions whose charge has one of these tags. Ignored when includedTags is set "
    excludedTags: [UUID!]
    " only transactions on one of these bank accounts or cards "
    includedAccounts: [UUID!]
    " leave out transactions on one of these bank accounts or cards. Ignored when includedAccounts is set "
    excludedAccounts: [UUID!]
  }

  " the length of one period of the balance report "
  enum BalanceReportPeriodLength {
    " one calendar month "
    MONTHLY
    " two calendar months, starting in January "
    BI_MONTHLY
    " a calendar quarter "
    QUARTERLY
    " January to June, or July to December "
    SEMI_ANNUALLY
    " a calendar year "
    ANNUALLY
  }

  " cash in and out of one business, period by period "
  type BalanceReport {
    " every period of the range in order, the ones with no transactions included "
    periods: [BalanceReportPeriod!]!
    " the whole range together "
    total: BalanceReportTotals!
    " what the bank accounts held when the report's first day began. Null when no bank had reported a balance by then "
    openingBankBalance: BalanceReportBankBalance
  }

  " one period of the balance report "
  type BalanceReportPeriod {
    " the period's name: 2026-07 (a month, or the first of two), 2026-Q3, 2026-H2 or 2026 "
    key: String!
    " the period's first day, or the report's when that is later "
    fromDate: TimelessDate!
    " the period's last day, or the report's when that is earlier "
    toDate: TimelessDate!
    " what moved in the period "
    totals: BalanceReportTotals!
    " the net of this period and all the ones before it in the report. It starts from zero at the report's first day, so it is not the balance of the accounts: that is bankBalance "
    cumulativeNet: FinancialAmount!
    " what the bank accounts held at the end of the period, as the banks reported it. Null for a period that has not begun, and when no bank had reported a balance by then "
    bankBalance: BalanceReportBankBalance
  }

  " what the report's bank accounts held at the end of a day, as the banks reported it. Follows the report's owner and account filters, not its counterparty and tag filters. Cards, crypto wallets, deposits and securities are not in it, so it also moves when money goes to or comes from those, and when exchange rates change "
  type BalanceReportBankBalance {
    " all of it in USD, at the latest exchange rate on or before that day "
    total: FinancialAmount!
    " the balance of each currency that is not zero, not converted "
    byCurrency: [FinancialAmount!]!
    " the same per bank account, which add up to the total: the accounts that had reported a balance by that day, always in the same order "
    accounts: [BalanceReportAccountBalance!]!
    " the newest day, up to the one asked for, on which one of the banks reported a balance "
    asOfDate: TimelessDate!
    " the currencies left out of the total because no exchange rate was found for them "
    unconvertedCurrencies: [Currency!]!
  }

  " what one bank account held at the end of a day, as its bank reported it "
  type BalanceReportAccountBalance {
    account: FinancialAccount!
    " all of the account's currencies in USD, at the latest exchange rate on or before that day "
    total: FinancialAmount!
    " the balance of each currency that is not zero, not converted "
    byCurrency: [FinancialAmount!]!
    " the newest day, up to the one asked for, on which the bank reported a balance of the account "
    asOfDate: TimelessDate!
  }

  " cash in and out over some days, in USD "
  type BalanceReportTotals {
    " money in, in USD "
    income: FinancialAmount!
    " money out, in USD; zero or negative "
    expense: FinancialAmount!
    " income and expense together, in USD "
    net: FinancialAmount!
    " the same, per original currency, in that currency "
    byCurrency: [BalanceReportCurrencyTotals!]!
    " how many transactions were counted "
    transactionsCount: Int!
    " how many of them count as 0 USD because no exchange rate was found for them "
    unconvertedCount: Int!
  }

  " cash in and out in one currency, not converted "
  type BalanceReportCurrencyTotals {
    currency: Currency!
    " money in "
    income: FinancialAmount!
    " money out; zero or negative "
    expense: FinancialAmount!
    " income and expense together "
    net: FinancialAmount!
  }

  " a bank or card transaction as the balance report uses it: dated by its debit date and normalized to USD "
  type BalanceTransactions {
    " the transaction ID "
    id: UUID!
    " the charge the transaction belongs to "
    chargeId: UUID!
    " signed amount in the transaction's own currency: positive is money in, negative is money out "
    amount: FinancialAmount!
    " the amount in USD, same sign, at the latest exchange rate on or before the debit date. 0 when the currency is not supported or no rate exists (supported: ILS, USD, EUR, GBP, CAD, JPY, AUD, SEK, and the crypto coins USDC, GRT, ETH) "
    amountUsd: FinancialAmount!
    " the debit date (when the money moved): the user override, else the bank's debit date, else the date of the debit timestamp, else the event date "
    date: TimelessDate!
    " month of the debit date, 1 to 12 "
    month: Int!
    " year of the debit date "
    year: Int!
    " the transaction's charge; fails when the transaction has no charge "
    charge: Charge!
    " the other party of the transaction, when one is set on it "
    counterparty: FinancialEntity
    " whether this is a bank or card fee line "
    isFee: Boolean!
    " the description as the bank or card issuer reported it "
    description: String
    " the bank account or card the transaction is on "
    account: FinancialAccount!
  }
`;
