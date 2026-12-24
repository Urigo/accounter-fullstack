import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The bank deposit a charge is assigned to. Null when the charge is not assigned to a deposit. "
    depositByCharge(chargeId: UUID!): BankDeposit @requiresAuth
    " The open bank deposits a charge could be assigned to: those in the currency and on the bank account of the charge's transactions (a deposit that has no currency or account yet matches any). Returns no deposits and an error text when the charge's transactions span several currencies or accounts. Use it before assignChargeToDeposit or createDepositFromCharge. "
    relevantDepositsForCharge(chargeId: UUID!): RelevantDepositsResult! @requiresAuth
  }

  " Result of relevantDepositsForCharge: matched open deposits, or an error if the charge has multiple currencies or accounts "
  type RelevantDepositsResult {
    " the charge id "
    id: ID!
    " open deposits matching the charge; empty when the charge has no transactions or when error is set "
    deposits: [BankDeposit!]!
    " Set when the charge transactions have multiple currencies or multiple accounts "
    error: String
    " Suggested open date for a new deposit created from the charge: the earliest date of the charge's transactions or of a not-yet-assigned transaction that put money into a deposit on the same account and currency "
    suggestedOpenDate: TimelessDate
  }

  extend type BankDepositCharge {
    " The bank deposit this charge is assigned to. Null until the charge is assigned to one "
    deposit: BankDeposit
  }

  extend type Mutation {
    " Assign a charge (money placed into, withdrawn from or interest paid by a deposit) to a bank deposit; a charge already assigned to another deposit is moved. The charge needs at least one transaction, and all its transactions must be on the deposit's bank account and in its currency; a deposit that has no account or currency yet takes them from the charge. Returns the deposit. "
    assignChargeToDeposit(
      chargeId: UUID!
      " id of the deposit (a UUID, typed as String) "
      depositId: String!
    ): BankDeposit! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"]) @agent
    " Create a bank deposit from a charge and assign the charge to it in one call. Currency and bank account come from the charge's transactions and the open date is their earliest date (debit date, else event date). Fails when the charge has no transactions or its transactions span several currencies or accounts. The two writes are not one transaction. "
    createDepositFromCharge(
      chargeId: UUID!
      " name of the new deposit "
      name: String!
    ): BankDeposit! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"]) @agent
  }

  " Metadata for Bank Deposit, including current balance, total interest, total deposit amount, and associated transactions. "
  type BankDepositMetadata {
    " the deposit id "
    id: ID!
    " what is still held in the deposit, from the bank account's point of view: negative while money is in the deposit, zero once it is all back. Includes interest the bank capitalized when the timeline can be built. Deposit currency, although the amount is labelled ILS "
    currentBalance: FinancialAmount!
    " interest received on the deposit: the transactions listed in interestTransactionIds. Includes capitalized interest when the timeline can be built. Deposit currency, although the amount is labelled ILS "
    totalInterest: FinancialAmount!
    " sum of the positive principal transactions, that is money that came back from the deposit to the bank account. Deposit currency, although the amount is labelled ILS "
    totalDeposit: FinancialAmount!
    " date of the deposit's latest transaction, offered as its close date; null while the balance is not zero "
    potentialCloseDate: TimelessDate
    " the bank transactions of all the charges assigned to the deposit "
    transactions: [Transaction!]!
    " ids of the transactions that count as interest; the others are principal, money moved into or out of the deposit. Decided per charge by the bank's description; where it does not say, the charge's largest transaction is principal and the rest are interest "
    interestTransactionIds: [UUID!]!
  }

  extend type BankDeposit {
    " balance, interest and transactions computed from the charges assigned to the deposit "
    metadata: BankDepositMetadata!
    " The deposit replayed event by event the way the bank treats it (see the deposit ledger). Null when the timeline can't be built (e.g. a missing exchange rate) "
    timeline: BankDepositTimeline
  }

  " Where a timeline step's capitalized interest and tax come from "
  enum BankDepositTimelineSource {
    " The bank's deposits tax-collection report "
    BANK
    " The bank's report, split among several deposits with an event on the same day "
    BANK_ALLOCATED
    " Inferred from the closed deposit's unexplained principal "
    INFERRED
  }

  " One deposit event (a charge): what the bank realized on it and the principal it left "
  type BankDepositTimelineStep {
    id: ID!
    " The charge this event comes from "
    chargeId: UUID!
    " The bank transactions of the event: all of the charge's, unless the charge moves principal on several dates "
    transactionIds: [UUID!]!
    " Date of the event "
    date: TimelessDate!
    " Exchange rate of the event: local currency per deposit-currency unit (1 for local deposits) "
    rate: Float!
    " Principal moved into (+) or out of (−) the deposit, deposit currency "
    principalFlow: FinancialAmount!
    " Interest paid out with the event (the charge's interest lines), deposit currency "
    visibleInterest: FinancialAmount!
    " FX revaluation of the carried principal, local currency "
    revaluation: FinancialAmount!
    " Interest the bank capitalized into the deposit, deposit currency "
    capitalizedInterest: FinancialAmount!
    " Interest the bank capitalized into the deposit, local currency "
    capitalizedInterestLocal: FinancialAmount!
    " Tax the bank withheld inside the deposit (on the capitalized interest), local currency "
    taxCapitalized: FinancialAmount!
    " Tax the bank withheld from the paid-out interest, local currency "
    taxPaidOut: FinancialAmount!
    " Principal left in the deposit after the event, deposit currency "
    principalAfter: FinancialAmount!
    " Book value of the deposit after the event, local currency "
    localBalanceAfter: FinancialAmount!
    " Where the capitalized interest and tax of this step come from; null when the bank reported nothing for the event and nothing was inferred "
    source: BankDepositTimelineSource
    " Problems found while matching the bank's figures to this event "
    warnings: [String!]!
  }

  " A bank deposits tax-collection row of the deposit's account that matched no deposit event "
  type BankDepositUnmatchedTaxEvent {
    id: ID!
    " Date of the row in the bank's report "
    date: TimelessDate!
    " The bank's description of the action, as reported "
    actionTypeDescription: String!
    " Taxable amount of the row (gross interest), local currency "
    taxableAmount: FinancialAmount!
  }

  " A booked year-end revaluation checkpoint (31/12, at that day's rate) of a foreign-currency deposit "
  type BankDepositYearEnd {
    id: ID!
    " The year-end day, 31 December "
    date: TimelessDate!
    " FX revaluation of the carried principal at the year end, local currency "
    revaluation: FinancialAmount!
  }

  " A deposit's event-by-event accounting "
  type BankDepositTimeline {
    " The deposit id "
    id: ID!
    " One step per charge assigned to the deposit and date it moved principal on, in date order "
    steps: [BankDepositTimelineStep!]!
    " Year-end revaluations applied between the steps "
    yearEnds: [BankDepositYearEnd!]!
    " Rows of the bank's deposits tax-collection report on the deposit's account that matched no step "
    unmatchedTaxEvents: [BankDepositUnmatchedTaxEvent!]!
    " Problems that concern the whole deposit rather than one step "
    warnings: [String!]!
  }
`;
