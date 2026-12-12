import { gql } from 'graphql-modules';

export default gql`
  extend type CreditcardBankCharge {
    " the credit card transactions this charge's bank debits pay for: every transaction of the card statements in creditCardStatements, flattened. A statement is a card account's transactions in one currency with the same debit date "
    creditCardTransactions: [Transaction!]!
    " true when every bank debit of the charge (fees aside) settles card statements whose totals add up exactly to the debit; false when one has no statement or the totals differ, for example because card transactions are missing "
    validCreditCardAmount: Boolean!
    " the card statements (billing cycles) this charge's bank debits pay for: the stored links (confirmed), else a match computed on read that is not stored (unconfirmed) "
    creditCardStatements: [CreditCardStatement!]!
    " card statements a person may link to each bank debit of the charge, ranked: for a debit with no statement, with only an unconfirmed match, or whose linked statements do not add up to it. Leaves out the statements already in creditCardStatements "
    creditCardStatementSuggestions: [CreditCardStatementSuggestions!]!
  }

  extend type Mutation {
    " Link a bank debit to the card statement(s) it pays (a credit card bill paid from a bank account), or confirm a computed match. Stores MANUAL links, all or none, and clears an earlier unlink or dismissal of the same statements. Refuses a bank transaction or card account of another business, an account that is not a credit card, a card or fee transaction as the debit, a statement in another currency than the debit, and a statement already linked to another debit. A stored link decides how the charge is booked: the ledger books the debit against the linked card accounts. Flags the charge for accountant review again and returns it. "
    linkCreditCardStatements(
      " the bank transaction that debits the card bill "
      bankTransactionId: UUID!
      " the statements it pays; one debit can pay several "
      statements: [CreditCardStatementKeyInput!]!
    ): CreditCardStatementLinkResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Reject a computed match between a bank debit and card statements without linking anything: the statements are not proposed or linked automatically for that debit again. Linking them by hand undoes it. Refuses a statement that is linked to the debit (unlink it instead) or is in another currency than the debit. Flags the charge for accountant review again and returns it. "
    dismissCreditCardStatements(
      " the bank transaction the match was computed for "
      bankTransactionId: UUID!
      " the matched statements to reject "
      statements: [CreditCardStatementKeyInput!]!
    ): CreditCardStatementLinkResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Destructive: remove the stored link between a bank debit and one card statement, and record it as rejected so it is not proposed or linked automatically for that debit again. Linking it by hand undoes it, as a MANUAL link. Fails when the statement is not linked to that debit. Afterwards, a debit with no links left is booked as before links existed: when its counterparty is an internal wallet (such as the card issuer) and the charge has no invoice or receipt, against the account whose number is the debit's reference, and when no account has that number its ledger reports a missing account (for a card issuer, with a hint to link it); otherwise against its counterparty. A charge whose counterparty is not a card issuer is a common charge again, which needs documents. Flags the charge for accountant review again and returns it. "
    unlinkCreditCardStatement(
      " the bank transaction that debits the card bill "
      bankTransactionId: UUID!
      " the linked statement to remove "
      statement: CreditCardStatementKeyInput!
    ): CreditCardStatementLinkResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
  }

  " how a bank debit got linked to a card statement "
  enum CreditCardStatementLinkMethod {
    " the bank row identifies the card (reference, description or raw bank data) "
    REFERENCE
    " the amount matches the statement total (or a combination of statements) "
    AMOUNT
    " linked by a user "
    MANUAL
  }

  " a card billing cycle: the card account's transactions in one currency sharing a debit date "
  type CreditCardStatement {
    " synthetic id, derived from the card account, currency and debit date "
    id: ID!
    " the credit card account the statement belongs to "
    cardAccount: FinancialAccount!
    " the currency of the statement's transactions "
    currency: Currency!
    " the date the card bill is debited from the bank: the transactions' debit date, or its override "
    debitDate: TimelessDate!
    " sum of the statement's card transactions "
    total: FinancialAmount!
    " the card transactions of the statement "
    transactions: [Transaction!]!
    " the bank debit settling this statement, if linked or matched "
    bankTransaction: Transaction
    " how the statement was linked or matched to its bank debit; null for a suggestion "
    linkMethod: CreditCardStatementLinkMethod
    " true when the link is stored, false when it is a match computed on read or a suggestion "
    confirmed: Boolean!
  }

  " a candidate set of statements for a bank debit "
  type CreditCardStatementSuggestion {
    " the statements to link together "
    statements: [CreditCardStatement!]!
    " short explanation of the ranking "
    reason: String!
    " a statement a user unlinked or dismissed for this bank debit, offered to undo that. Never linked automatically "
    previouslyRejected: Boolean!
  }

  " ranked candidate statements a person may link to a bank debit, instead of or in addition to the ones shown "
  type CreditCardStatementSuggestions {
    " the bank debit the suggestions are for "
    bankTransaction: Transaction!
    " the candidates, best first "
    suggestions: [CreditCardStatementSuggestion!]!
  }

  " identifies a card statement "
  input CreditCardStatementKeyInput {
    " the credit card account "
    cardAccountId: UUID!
    " the currency of the statement "
    currency: Currency!
    " the statement's debit date "
    debitDate: TimelessDate!
  }

  " result type for credit card statement link mutations "
  union CreditCardStatementLinkResult = CreditCardStatementLinkSuccessfulResult | CommonError

  " the charge of the bank debit, after the link change "
  type CreditCardStatementLinkSuccessfulResult {
    " the charge, with its fresh accountant approval status "
    charge: Charge!
  }
`;
