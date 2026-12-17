import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Bank and card transactions by id, in the order given. Fails when any id is not found "
    transactionsByIDs(transactionIDs: [UUID!]!): [Transaction!]! @requiresAuth
    " Every bank and card transaction whose counterparty is the given business, in all the businesses the caller can read, newest event date first. Not paginated. For more filters use transactionsByFilters with byCounterparties "
    transactionsByFinancialEntity(
      " The counterparty business (financial entity id) "
      financialEntityID: UUID!
    ): [Transaction!]! @requiresAuth
    " Bank and card transactions that match all the given filters, newest event date first. Search here by date, charge, counterparty, missing counterparty or free text. Not paginated: every match is returned, so bound the query with dates, charges or ids. The result always stays within the businesses the caller can read. Amounts are signed: positive is money in, negative is money out. "
    transactionsByFilters(
      " Omitted, or with no field set: every transaction in the read scope "
      filters: TransactionsFilters
    ): [Transaction!]! @requiresAuth
  }

  " filter options for the transactionsByFilters query "
  input TransactionsFilters {
    " Include only transactions with one of these transaction ids "
    byIds: [UUID!]
    " Include only transactions linked to one of these charges "
    byChargeIds: [UUID!]
    " Include only transactions owned by one of these financial entities (must be within the authorized read scope) "
    byOwners: [UUID!]
    " Include only transactions with event date on or after this date "
    fromEventDate: TimelessDate
    " Include only transactions with event date on or before this date "
    toEventDate: TimelessDate
    " Include only transactions with debit date on or after this date. The debit date is the user override when set, else the bank's debit date; transactions with neither are left out "
    fromDebitDate: TimelessDate
    " Include only transactions with debit date on or before this date. The debit date is the user override when set, else the bank's debit date; transactions with neither are left out "
    toDebitDate: TimelessDate
    " Include only transactions with any date (event or debit) on or after this date. With toAnyDate, the event date or the debit date must fall inside the range "
    fromAnyDate: TimelessDate
    " Include only transactions with any date (event or debit) on or before this date. With fromAnyDate, the event date or the debit date must fall inside the range "
    toAnyDate: TimelessDate
    " Include only transactions whose counterparty is one of these financial entities "
    byCounterparties: [UUID!]
    " Include only transactions with a missing counterparty (no linked business) "
    withMissingCounterparty: Boolean
    " Include only transactions with missing required info: no counterparty, or no debit date (neither the bank's nor an override) "
    withMissingInfo: Boolean
    " Include only transactions containing this text, case-insensitive, in the source description, reference, counter account, origin key or counterparty name, or in the amount (thousands separators are ignored) "
    freeText: String
  }

  extend type Mutation {
    " Updates the user-editable fields of one bank or card transaction: counterparty, charge link, debit date override and fee flag. Returns the transaction as it is after the update. Moving it to another charge deletes the former charge when that leaves it with no transactions, documents or misc expenses and no discussions of its own. That deletion is not reported here; use updateTransactions to get deletedChargeIds. A request that declares an agent client is refused a move that would leave the former charge empty: it has to use mergeCharges or deleteCharge, which ask for a confirmation. The transaction's charge, and the charge it is moved to, drop from APPROVED to PENDING accountant status. Not one database transaction; failures come back as CommonError or as a GraphQL error. "
    updateTransaction(
      transactionId: UUID!
      " The values to set. Omitted or null fields are left as is "
      fields: UpdateTransactionInput!
    ): UpdateTransactionResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Sets the same values on several bank or card transactions at once: counterparty, charge link, debit date override and fee flag. Use it to categorise a group of transactions or to gather them into one charge. Former charges left with no transactions, documents or misc expenses, and with no discussions of their own, are deleted and listed in deletedChargeIds. A request that declares an agent client is refused a move that would leave the former charge empty: it has to use mergeCharges or deleteCharge, which ask for a confirmation. Every former and new charge drops from APPROVED to PENDING accountant status. Not one database transaction; failures come back as CommonError or as a GraphQL error. "
    updateTransactions(
      " The transactions to update. Ids that do not exist are skipped without an error, unless fields.chargeId is the all-zero UUID "
      transactionIds: [UUID!]!
      " The values to set on every listed transaction. Omitted or null fields are left as is "
      fields: UpdateTransactionInput!
    ): UpdateTransactionsResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
  }

  extend interface Charge {
    " list of financial/bank transactions linked to the charge "
    transactions: [Transaction!]!
  }

  extend type CommonCharge {
    transactions: [Transaction!]!
  }

  extend type FinancialCharge {
    transactions: [Transaction!]!
  }

  extend type ConversionCharge {
    transactions: [Transaction!]!
  }

  extend type SalaryCharge {
    transactions: [Transaction!]!
  }

  extend type InternalTransferCharge {
    transactions: [Transaction!]!
  }

  extend type DividendCharge {
    transactions: [Transaction!]!
  }

  extend type BusinessTripCharge {
    transactions: [Transaction!]!
  }

  extend type MonthlyVatCharge {
    transactions: [Transaction!]!
  }

  extend type BankDepositCharge {
    transactions: [Transaction!]!
  }

  extend type CreditcardBankCharge {
    transactions: [Transaction!]!
  }

  extend type ForeignSecuritiesCharge {
    transactions: [Transaction!]!
  }

  " A single movement on a bank account or credit card, as the bank or card issuer reported it, attached to exactly one charge. Only the counterparty, the charge link, the debit date and the fee flag are user-editable (updateTransaction, updateTransactions) "
  interface Transaction {
    id: UUID!
    " external key / identifier in the bank or card (אסמכתא) "
    referenceKey: String
    " when the purchase or event happened, as opposed to when the money moved (effectiveDate) "
    eventDate: TimelessDate!
    " the debit date: when the money actually moved. Resolved in order: the user override, the debit timestamp, the bank's debit date, and for ILS transactions only the event date. Null when none of them exists "
    effectiveDate: TimelessDate # TODO: this should be required, but lots are missing in the DB
    " the bank's own debit date, returned only when it differs from effectiveDate (the date was overridden or completed); null otherwise "
    sourceEffectiveDate: TimelessDate
    " the exact debit date and time, when the source reports one "
    exactEffectiveDate: DateTime
    " CREDIT when the amount is positive (money in), DEBIT otherwise (money out) "
    direction: TransactionDirection!
    " signed amount in the transaction's own currency: positive is money in, negative is money out "
    amount: FinancialAmount!
    " description of the transaction, as defined by the bank/card; an empty string when there is none "
    sourceDescription: String!
    " effective bank / card balance, after the transaction "
    balance: FinancialAmount!
    " when the initial transaction was created from the first event we found "
    createdAt: DateTime!
    " when the transaction was last updated "
    updatedAt: DateTime!
    " true for a bank or card fee line, which is left out of the charge total and of the counterparty derivation unless every transaction of the charge is a fee "
    isFee: Boolean
    " containing charge ID "
    chargeId: UUID!
    " owning business (financial entity) of this transaction "
    ownerId: UUID!
  }

  " The direction of the transaction "
  enum TransactionDirection {
    " money out: the amount is zero or negative "
    DEBIT
    " money in: the amount is positive "
    CREDIT
  }

  " Any bank or card transaction that is not a leg of a currency conversion charge. Fields are described on the Transaction interface "
  type CommonTransaction implements Transaction {
    id: UUID!
    referenceKey: String
    eventDate: TimelessDate!
    effectiveDate: TimelessDate # TODO: this should be required, but lots are missing in the DB
    sourceEffectiveDate: TimelessDate
    exactEffectiveDate: DateTime
    direction: TransactionDirection!
    amount: FinancialAmount!
    sourceDescription: String!
    balance: FinancialAmount!
    createdAt: DateTime!
    updatedAt: DateTime!
    isFee: Boolean
    chargeId: UUID!
    ownerId: UUID!
  }

  " One leg of a currency exchange: a transaction whose charge is stored as a CONVERSION charge. It adds the conversion side and rates; the other fields are described on the Transaction interface "
  type ConversionTransaction implements Transaction {
    id: UUID!
    referenceKey: String
    eventDate: TimelessDate!
    " as Transaction.effectiveDate, but required here: selecting it is an error for a conversion transaction with no debit date "
    effectiveDate: TimelessDate!
    sourceEffectiveDate: TimelessDate
    exactEffectiveDate: DateTime
    direction: TransactionDirection!
    amount: FinancialAmount!
    sourceDescription: String!
    balance: FinancialAmount!
    " QUOTE when the amount is positive (the currency bought), BASE otherwise (the currency sold) "
    type: ConversionTransactionType!
    " the exchange rate the bank applied to the conversion "
    bankRate: Rate!
    " the official exchange rate between the local currency and the transaction's currency on the event date "
    officialRateToLocal: Rate
    createdAt: DateTime!
    updatedAt: DateTime!
    isFee: Boolean
    chargeId: UUID!
    ownerId: UUID!
  }

  " Side of a currency conversion that a transaction is on "
  enum ConversionTransactionType {
    " the buy side: the currency received (positive amount) "
    QUOTE
    " the sell side: the currency paid (zero or negative amount) "
    BASE
  }

  " The fields updateTransaction and updateTransactions can set. A field that is omitted or null is left as is, so none of them can be cleared "
  input UpdateTransactionInput {
    " The counterparty: the business (financial entity id) on the other side of the transaction "
    counterpartyId: UUID
    " Moves the transaction(s) to this existing charge. The all-zero UUID (00000000-0000-0000-0000-000000000000) creates one new charge and moves all of them into it "
    chargeId: UUID
    " Debit date override: the date the money actually moved, used instead of the bank's debit date "
    effectiveDate: TimelessDate
    " Marks the transaction as a bank or card fee (true) or not (false) "
    isFee: Boolean
  }

  " result type for updateTransaction "
  union UpdateTransactionResult = CommonTransaction | ConversionTransaction | CommonError # TODO: update to match more than common transaction
  " result type for updateTransactions "
  union UpdateTransactionsResult = UpdatedTransactionsSuccessfulResult | CommonError # TODO: update to match more than common transaction
  " result type for successful updateTransactions mutation "
  union UpdatedTransaction = CommonTransaction | ConversionTransaction
  " result type for successful updateTransactions mutation "
  type UpdatedTransactionsSuccessfulResult {
    " the updated transactions, as they are after the update "
    transactions: [UpdatedTransaction!]!
    " former charges the update left with no transactions, documents or misc expenses, and therefore deleted "
    deletedChargeIds: [UUID!]!
  }
`;
