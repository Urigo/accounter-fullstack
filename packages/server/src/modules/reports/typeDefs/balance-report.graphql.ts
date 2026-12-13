import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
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
