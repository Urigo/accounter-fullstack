import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The customer record that Green Invoice (the invoicing service) holds for one client, read live from Green Invoice. Fails with Failed to fetch Green Invoice client when the id is not a client or the client has no Green Invoice id stored. For the client as stored here, use client. "
    greenInvoiceClient(
      " id of the client, which is its business id "
      clientId: UUID!
    ): GreenInvoiceClient! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Import the documents issued in Green Invoice (the invoicing service) that are not stored yet, and refresh the status and linked documents of the ones that are. Each new document gets its file stored and is attached to the charge of a document it is linked to, or to a new charge. Returns only the documents added by this run. Reads from Green Invoice and uploads files, so it can be slow. "
    syncGreenInvoiceDocuments(
      " the business to attach the imported documents to; must be one the caller may write to "
      ownerId: UUID!
      " true or omitted: only the first page of 100 documents, sorted by creation date, is read from Green Invoice. false or null: every page is read "
      singlePageLimit: Boolean
    ): [Document!]! @requiresAuth @requiresRole(role: "business_owner")
  }
  extend type IssuedDocumentInfo {
    " the document as Green Invoice holds it now, read live and returned in the shape of a document draft. Fails when the document has no external id or cannot be read "
    originalDocument: DocumentDraft
  }

  extend type ClientIntegrations {
    " the customer record Green Invoice holds for this client, read live; null when no Green Invoice id is stored for the client "
    greenInvoiceInfo: GreenInvoiceClient
  }

  " A customer record as Green Invoice (the invoicing service) holds it. Every field except greenInvoiceId and businessId is read live from Green Invoice, not from the local database "
  type GreenInvoiceClient {
    " country of the customer in Green Invoice; null when none is set there "
    country: Country
    " email addresses of the customer in Green Invoice, followed by one fixed address the server always appends "
    emails: [String!]
    " id of the customer in Green Invoice "
    greenInvoiceId: ID
    " id of the local client (its business id) that stores this Green Invoice id; fails when no client does "
    businessId: UUID!
    name: String
    phone: String
    " tax id of the customer in Green Invoice "
    taxId: String
    " never populated: always null "
    self: Boolean
    address: String
    city: String
    zip: String
    fax: String
    mobile: String
    " never populated: always null "
    add: Boolean
  }
`;
