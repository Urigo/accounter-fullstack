import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The client record of a business you sell to: billing emails, default document type and ids in external systems. businessId is the id of the business; a client has no id of its own. Errors with Failed to fetch client when the business is not a client. "
    client(businessId: UUID!): Client! @requiresAuth
    " All clients (businesses you sell to) of the businesses in scope. Not paginated and in no particular order. "
    allClients: [Client!]! @requiresAuth
  }

  extend type Mutation {
    " Update a client record: billing emails, default document type, ids in external systems, or the business it is attached to. Omitted fields keep their value; emails replaces the whole list; integrations is merged key by key. When the client is linked to Green Invoice, the new emails are also pushed to the Green Invoice customer. Returns CommonError when a step fails; the local update may already be saved by then. "
    updateClient(
      " id of the business the client record belongs to "
      businessId: UUID!
      fields: ClientUpdateInput!
    ): UpdateClientResponse!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(external: true)
    " Make an existing business a client: adds the client record and always creates a matching customer in Green Invoice, storing its id on the client. Create the business first with insertNewBusiness. If the Green Invoice step fails, CommonError is returned but the client record stays. "
    insertClient(fields: ClientInsertInput!): UpdateClientResponse!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(external: true)
  }

  " A business you sell to: the business plus billing emails, a default document type and its ids in external systems "
  type Client {
    " the id of the business; a client has no id of its own "
    id: UUID!
    " the (admin) business this client record belongs to "
    ownerId: UUID!
    " the business this client record extends; its id is the same value as Client.id "
    originalBusiness: LtdFinancialEntity!
    " email addresses of the client for the documents issued to it; empty when none "
    emails: [String!]!
    " default type of document issued to this client. A contract carries its own type in Contract.documentType "
    generatedDocumentType: DocumentType!
    " the client's ids in external systems; not accounting data "
    integrations: ClientIntegrations!
  }

  " A client's ids in external systems. A null field means that integration is not configured "
  type ClientIntegrations {
    " the business id followed by -integrations "
    id: ID!
    hiveId: String
    linearId: String
    slackChannelKey: String
    notionId: String
    workflowyUrl: String
  }

  " fields for inserting a new client "
  input ClientInsertInput {
    " the existing business that becomes a client "
    businessId: UUID!
    " email addresses of the client for the documents issued to it; duplicates are dropped case-insensitively. Default empty "
    emails: [String!]
    " default type of document issued to this client "
    generatedDocumentType: DocumentType!
    " the client's ids in external systems. greenInvoiceId is overwritten with the id of the customer created in Green Invoice "
    integrations: ClientIntegrationsInput
  }

  " fields for updating an existing client. Omitted fields keep their stored value "
  input ClientUpdateInput {
    " move the client record to this business "
    newBusinessId: UUID
    " replaces the whole list of email addresses; duplicates are dropped case-insensitively "
    emails: [String!]
    " default type of document issued to this client "
    generatedDocumentType: DocumentType
    " merged key by key with the stored ids: keys not passed are kept, a key passed as null is cleared "
    integrations: ClientIntegrationsInput
  }

  " integrations input for client insert/update "
  input ClientIntegrationsInput {
    " id of the client's customer record in Green Invoice; document issuing and invoice sync address the client by it "
    greenInvoiceId: UUID
    hiveId: String
    linearId: String
    slackChannelKey: String
    notionId: String
    workflowyUrl: String
  }

  " result of updateClient and insertClient: the client, or CommonError with the reason it failed "
  union UpdateClientResponse = Client | CommonError

  extend type LtdFinancialEntity {
    " the client record of the business; null when the business is not a client "
    clientInfo: Client
    " whether the business is a client (has a matching clients record) "
    isClient: Boolean!
  }
`;
