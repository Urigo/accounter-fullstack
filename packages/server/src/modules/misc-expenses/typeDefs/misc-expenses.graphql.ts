import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The misc expenses of one charge: its hand-entered ledger entries. An unknown charge returns an empty list "
    miscExpensesByCharge(chargeId: UUID!): [MiscExpense!]! @requiresAuth
  }

  extend type Mutation {
    " Updates one misc expense. Omitted or null fields are left as is, so a field cannot be cleared. fields.chargeId moves the expense to another charge; the former charge is deleted when that leaves it with no transactions, documents or misc expenses and no discussions of its own, which is not reported. A request that declares an agent client is refused a move that would leave the former charge empty: it has to use mergeCharges or deleteCharge, which ask for a confirmation. The charges involved drop from APPROVED to PENDING accountant status. The ledger is not regenerated: call regenerateLedgerRecords afterwards. Any failure is reported as one generic error. "
    updateMiscExpense(
      id: UUID!
      " The values to set. Omitted or null fields are left as is "
      fields: UpdateMiscExpenseInput!
    ): MiscExpense! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"]) @agent
    " Adds a misc expense to a charge: a hand-entered ledger entry, booked from the creditor (credit side) to the debtor (debit side), for amounts that no bank transaction or document carries. It becomes one ledger record when the charge's ledger is generated. The charge drops from APPROVED to PENDING accountant status. The ledger is not regenerated: call regenerateLedgerRecords afterwards. There is no duplicate check, and any failure, an unknown charge included, is reported as one generic error. "
    insertMiscExpense(
      " The charge the expense is added to "
      chargeId: UUID!
      fields: InsertMiscExpenseInput!
    ): MiscExpense! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"]) @agent
    " Adds several misc expenses to one charge in a single statement, each as insertMiscExpense does, and returns the charge. The ledger is not regenerated: call regenerateLedgerRecords afterwards "
    insertMiscExpenses(
      " The charge the expenses are added to "
      chargeId: UUID!
      expenses: [InsertMiscExpenseInput!]!
    ): Charge! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"]) @agent
    " Deletes one misc expense. Its charge is deleted too when that leaves it with no transactions, documents or misc expenses and no discussions of its own, which is not reported; otherwise the charge drops from APPROVED to PENDING accountant status. Returns true even when no expense has that id. The ledger is not regenerated: call regenerateLedgerRecords afterwards. "
    deleteMiscExpense(id: UUID!): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
  }

  " A hand-entered ledger entry on a charge, booked from a creditor to a debtor, for amounts that no bank transaction or document carries. Each one becomes one ledger record when the charge's ledger is generated "
  type MiscExpense {
    id: UUID!
    charge: Charge!
    chargeId: UUID!
    " the credit side of the entry: a business or a tax category "
    creditor: FinancialEntity!
    " the debit side of the entry: a business or a tax category "
    debtor: FinancialEntity!
    " amount in its own currency. A negative amount swaps the sides: the creditor is debited and the debtor credited. Another currency than the local one is converted at the exchange rate of the value date "
    amount: FinancialAmount!
    description: String
    " the cash / settlement date of the entry, a full timestamp; the ledger record gets the day it falls on "
    valueDate: DateTime!
    " the accrual / recognition date of the entry "
    invoiceDate: TimelessDate!
  }

  " The fields updateMiscExpense can set. A field that is omitted or null is left as is "
  input UpdateMiscExpenseInput {
    " Moves the expense to this charge "
    chargeId: UUID
    " The credit side: a business or tax category id "
    creditorId: UUID
    " The debit side: a business or tax category id "
    debtorId: UUID
    " Amount in the given currency; negative swaps the sides "
    amount: Float
    currency: Currency
    description: String
    " The cash / settlement date, a full timestamp "
    valueDate: DateTime
    " The accrual / recognition date "
    invoiceDate: TimelessDate
  }

  " A misc expense to add: one hand-entered ledger entry from the creditor to the debtor "
  input InsertMiscExpenseInput {
    " The credit side: a business or tax category id "
    creditorId: UUID!
    " The debit side: a business or tax category id "
    debtorId: UUID!
    " Amount in the given currency. A negative amount swaps the sides: the creditor is debited and the debtor credited "
    amount: Float!
    " Currency of the amount. Another currency than the local one is converted at the exchange rate of the value date "
    currency: Currency!
    " Becomes the description of the ledger record "
    description: String
    " The cash / settlement date, a full timestamp; the ledger record gets the day it falls on "
    valueDate: DateTime!
    " The accrual / recognition date "
    invoiceDate: TimelessDate!
  }

  extend interface Charge {
    " the misc expenses of the charge: its hand-entered ledger entries "
    miscExpenses: [MiscExpense!]!
  }

  extend type BankDepositCharge {
    miscExpenses: [MiscExpense!]!
  }

  extend type BusinessTripCharge {
    miscExpenses: [MiscExpense!]!
  }

  extend type CommonCharge {
    miscExpenses: [MiscExpense!]!
  }

  extend type ConversionCharge {
    miscExpenses: [MiscExpense!]!
  }

  extend type CreditcardBankCharge {
    miscExpenses: [MiscExpense!]!
  }

  extend type DividendCharge {
    miscExpenses: [MiscExpense!]!
  }

  extend type FinancialCharge {
    miscExpenses: [MiscExpense!]!
  }

  extend type ForeignSecuritiesCharge {
    miscExpenses: [MiscExpense!]!
  }

  extend type InternalTransferCharge {
    miscExpenses: [MiscExpense!]!
  }

  extend type MonthlyVatCharge {
    miscExpenses: [MiscExpense!]!
  }

  extend type SalaryCharge {
    miscExpenses: [MiscExpense!]!
  }
`;
