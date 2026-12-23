import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " One financial entity by id when you do not know whether the id is a business or a tax category, for example an account taken from a ledger record. Resolves to LtdFinancialEntity or TaxCategory. Errors with code NOT_FOUND when the id is unknown. "
    financialEntity(id: UUID!): FinancialEntity! @requiresAuth
    " Every financial entity, businesses and tax categories together, sorted by name, case-insensitive. Paging here is one-based, unlike allBusinesses, and pageInfo.currentPage comes back as page plus one. Use allBusinesses or taxCategories when you need one kind only. "
    allFinancialEntities(
      " one-based page number, default 1. Only used together with limit "
      page: Int
      " page size. Omit to get every entity in one page "
      limit: Int
      " only the entities in use in this calendar year: a debit or credit entity of a ledger record by invoice date, the business of a transaction by event date, or the debtor or creditor of a document by its date or of a misc expense by its invoice date. Omit for every entity "
      usedInYear: Int
    ): PaginatedFinancialEntities @requiresAuth
  }

  " One page of financial entities, as returned by allFinancialEntities "
  type PaginatedFinancialEntities {
    " the entities of this page, sorted by name "
    nodes: [FinancialEntity!]!
    " paging figures of the whole list; currentPage is the requested page plus one "
    pageInfo: PageInfo!
  }

  " Anything that can sit on the debit or credit side of a ledger record: a business (a real party) or a tax category (a bookkeeping account) "
  interface FinancialEntity implements Node {
    " a UUID; also the id of the Node interface: the object can be fetched again with node(id:) "
    id: ID!
    " the owning business whose books this record belongs to "
    ownerId: UUID
    name: String!
    " tax-authority reporting code the entity rolls up into for statutory annual filings; null when not set "
    irsCode: Int
    createdAt: DateTime!
    updatedAt: DateTime!
    " false for an entity marked as no longer in use "
    isActive: Boolean!
  }

  extend interface Charge {
    " the other party of the charge (vendor or customer), derived from its transactions, documents, ledger records and misc expenses. Null when there is none or more than one candidate "
    counterparty: FinancialEntity
  }

  extend type CommonCharge {
    " the other party of the charge (vendor or customer), derived from its transactions, documents, ledger records and misc expenses. Null when there is none or more than one candidate "
    counterparty: FinancialEntity
  }

  extend type FinancialCharge {
    " the other party of the charge (vendor or customer), derived from its transactions, documents, ledger records and misc expenses. Null when there is none or more than one candidate "
    counterparty: FinancialEntity
  }

  extend type ConversionCharge {
    " the other party of the charge (vendor or customer), derived from its transactions, documents, ledger records and misc expenses. Null when there is none or more than one candidate "
    counterparty: FinancialEntity
  }

  extend type SalaryCharge {
    " the other party of the charge (vendor or customer), derived from its transactions, documents, ledger records and misc expenses. Null when there is none or more than one candidate "
    counterparty: FinancialEntity
  }

  extend type InternalTransferCharge {
    " the other party of the charge (vendor or customer), derived from its transactions, documents, ledger records and misc expenses. Null when there is none or more than one candidate "
    counterparty: FinancialEntity
  }

  extend type DividendCharge {
    " the other party of the charge (vendor or customer), derived from its transactions, documents, ledger records and misc expenses. Null when there is none or more than one candidate "
    counterparty: FinancialEntity
  }

  extend type BusinessTripCharge {
    " the other party of the charge (vendor or customer), derived from its transactions, documents, ledger records and misc expenses. Null when there is none or more than one candidate "
    counterparty: FinancialEntity
  }

  extend type MonthlyVatCharge {
    " the other party of the charge (vendor or customer), derived from its transactions, documents, ledger records and misc expenses. Null when there is none or more than one candidate "
    counterparty: FinancialEntity
  }

  extend type BankDepositCharge {
    " the other party of the charge (vendor or customer), derived from its transactions, documents, ledger records and misc expenses. Null when there is none or more than one candidate "
    counterparty: FinancialEntity
  }

  extend type ForeignSecuritiesCharge {
    " the other party of the charge (vendor or customer), derived from its transactions, documents, ledger records and misc expenses. Null when there is none or more than one candidate "
    counterparty: FinancialEntity
  }

  extend type CreditcardBankCharge {
    " the other party of the charge (vendor or customer), derived from its transactions, documents, ledger records and misc expenses. Null when there is none or more than one candidate "
    counterparty: FinancialEntity
  }

  extend input UpdateChargeInput {
    " ignored by updateCharge: a charge's counterparty is derived, not stored. Set the counterparty on its transactions or documents instead "
    counterpartyId: UUID
  }

  extend interface Transaction {
    " the business assigned to this bank transaction as its other party; null when none is assigned yet "
    counterparty: FinancialEntity
  }
  extend type CommonTransaction {
    " the business assigned to this bank transaction as its other party; null when none is assigned yet "
    counterparty: FinancialEntity
  }

  extend type ConversionTransaction {
    " the business assigned to this bank transaction as its other party; null when none is assigned yet "
    counterparty: FinancialEntity
  }

  extend interface FinancialDocument {
    " the party being paid: the one that issued the document and recognises income. Null when not set "
    creditor: FinancialEntity
    " the party that owes: the one that received the document and recognises an expense. Null when not set "
    debtor: FinancialEntity
  }

  extend type Invoice {
    " the party being paid: the one that issued the document and recognises income. Null when not set "
    creditor: FinancialEntity
    " the party that owes: the one that received the document and recognises an expense. Null when not set "
    debtor: FinancialEntity
  }

  extend type Proforma {
    " the party being paid: the one that issued the document and recognises income. Null when not set "
    creditor: FinancialEntity
    " the party that owes: the one that received the document and recognises an expense. Null when not set "
    debtor: FinancialEntity
  }

  extend type Receipt {
    " the party being paid: the one that issued the document and recognises income. Null when not set "
    creditor: FinancialEntity
    " the party that owes: the one that received the document and recognises an expense. Null when not set "
    debtor: FinancialEntity
  }

  extend type InvoiceReceipt {
    " the party being paid: the one that issued the document and recognises income. Null when not set "
    creditor: FinancialEntity
    " the party that owes: the one that received the document and recognises an expense. Null when not set "
    debtor: FinancialEntity
  }

  extend type CreditInvoice {
    " the party being paid: the one that issued the document and recognises income. Null when not set "
    creditor: FinancialEntity
    " the party that owes: the one that received the document and recognises an expense. Null when not set "
    debtor: FinancialEntity
  }

  extend type Unprocessed {
    " the party being paid: the one that issued the document. Null when not set "
    creditor: FinancialEntity
    " the party that owes: the one that received the document. Null when not set "
    debtor: FinancialEntity
  }

  extend type OtherDocument {
    " the party being paid: the one that issued the document. Null when not set "
    creditor: FinancialEntity
    " the party that owes: the one that received the document. Null when not set "
    debtor: FinancialEntity
  }

  extend type LedgerRecord {
    " primary debit account: the business or tax category that value goes to "
    debitAccount1: FinancialEntity
    " optional second debit account carrying a split-out portion, most often input VAT on a purchase "
    debitAccount2: FinancialEntity
    " primary credit account: the business or tax category that value comes from "
    creditAccount1: FinancialEntity
    " optional second credit account carrying a split-out portion, typically output VAT on a sale "
    creditAccount2: FinancialEntity
  }

  extend type ProposedLedgerRecord {
    " primary debit account: the business or tax category that value goes to "
    debitAccount1: FinancialEntity
    " optional second debit account carrying a split-out portion, most often input VAT on a purchase "
    debitAccount2: FinancialEntity
    " primary credit account: the business or tax category that value comes from "
    creditAccount1: FinancialEntity
    " optional second credit account carrying a split-out portion, typically output VAT on a sale "
    creditAccount2: FinancialEntity
  }
`;
