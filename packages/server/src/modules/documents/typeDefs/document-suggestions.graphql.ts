import { gql } from 'graphql-modules';

export default gql`
  extend interface FinancialDocument {
    " values proposed for the document from its charge: owner, counterparty, amount and direction. Its fields are null when the document has no charge or the charge does not determine them "
    missingInfoSuggestions: DocumentSuggestions
  }

  extend type Invoice {
    missingInfoSuggestions: DocumentSuggestions
  }

  extend type Receipt {
    missingInfoSuggestions: DocumentSuggestions
  }

  extend type InvoiceReceipt {
    missingInfoSuggestions: DocumentSuggestions
  }

  extend type CreditInvoice {
    missingInfoSuggestions: DocumentSuggestions
  }

  extend type Proforma {
    missingInfoSuggestions: DocumentSuggestions
  }

  " Values suggested for a document, taken from the charge it is attached to. Nothing is applied: set them with updateDocument "
  type DocumentSuggestions {
    " The owner of the document's charge "
    owner: FinancialEntity
    " The counter-side of the document (opposite to it's owner): the single main counterparty of the charge "
    counterparty: FinancialEntity
    " The sum of the charge's transactions, signed (positive is money in); when there is none, the amount of the charge's documents "
    amount: FinancialAmount
    " The document direction (income or expense): true when the sum of the charge's transactions is positive, null when the charge has no transaction amount "
    isIncome: Boolean
  }
`;
