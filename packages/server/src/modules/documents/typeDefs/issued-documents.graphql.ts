import { gql } from 'graphql-modules';

export default gql`
  extend interface FinancialDocument {
    " set when this document was issued through the invoicing provider (Green Invoice): its id and status there. Null for any other document, such as an invoice received from a supplier "
    issuedDocumentInfo: IssuedDocumentInfo
  }

  extend type Invoice {
    issuedDocumentInfo: IssuedDocumentInfo
  }

  extend type Proforma {
    issuedDocumentInfo: IssuedDocumentInfo
  }

  extend type Receipt {
    issuedDocumentInfo: IssuedDocumentInfo
  }

  extend type InvoiceReceipt {
    issuedDocumentInfo: IssuedDocumentInfo
  }

  extend type CreditInvoice {
    issuedDocumentInfo: IssuedDocumentInfo
  }

  " Information about an issued document in the external system "
  type IssuedDocumentInfo {
    " same value as externalId "
    id: ID!
    " ID of the issued document in the external system "
    externalId: String!
    " Status of the issued document in the external system "
    status: DocumentStatus!
    " other issued documents linked to this one in the provider, for example an invoice and the receipt that settles it; null when there are none "
    linkedDocuments: [FinancialDocument!]
  }

  " Status of an issued document in the invoicing provider (Green Invoice). It tells whether the document is still outstanding there, not whether it is matched to a bank transaction "
  enum DocumentStatus {
    " still outstanding, typically an unpaid invoice "
    OPEN
    " closed in the provider: by closeDocument, by a later document that links to it, or issued already closed (an invoice-receipt) "
    CLOSED
    MANUALLY_CLOSED
    " cancelled by a credit invoice that links to it with link type CANCEL "
    CANCELLED_BY_OTHER_DOC
    CANCELLED
  }
`;
