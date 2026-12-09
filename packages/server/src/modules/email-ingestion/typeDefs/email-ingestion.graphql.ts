import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The business one of whose recognition emails matches the given sender address (case-insensitive; a stored entry may be a wildcard pattern), with its email-processing settings. Null when no business matches "
    businessEmailConfig(
      " sender email address to recognize the business by "
      email: String!
    ): BusinessEmailConfig
      @deprecated(
        reason: "Legacy gmail-listener path, superseded by the v2 email-ingestion flow where requestIngestControl recognizes the business and returns businessEmailConfig. Scheduled for removal after the gmail-listener cutover."
      )
      @requiresAuth
      @requiresRole(role: "gmail_listener")

    " List the email aliases routing incoming mail to a business (defaults to all businesses in scope), active and inactive, sorted by alias "
    emailIngestionAliases(
      " Limit the list to one business. It must be inside the caller's authorized business scope, otherwise the request is refused "
      businessId: UUID
    ): [EmailIngestionAlias!]! @requiresAuth @requiresRole(role: "business_owner")

    " List the rules that tag charges created from incoming mail by its sender (defaults to all businesses in scope) "
    emailIngestionSenderTagRules(
      " Limit the list to one business. It must be inside the caller's authorized business scope, otherwise the request is refused "
      businessId: UUID
    ): [EmailIngestionSenderTagRule!]! @requiresAuth @requiresRole(role: "business_owner")
  }

  extend type Mutation {
    insertEmailDocuments(
      documents: [FileScalar!]!
      userDescription: String!
      messageId: String
      businessId: UUID
    ): Boolean!
      @deprecated(
        reason: "Legacy gmail-listener path, superseded by the v2 ingestEmail mutation (gateway → server) which persists documents under the recognized business. Scheduled for removal after the gmail-listener cutover."
      )
      @requiresAuth
      @requiresRole(role: "gmail_listener")

    " Provision a new email alias that routes incoming mail to the given business "
    createEmailIngestionAlias(input: CreateEmailIngestionAliasInput!): EmailIngestionAliasResult!
      @requiresAuth
      @requiresRole(role: "business_owner")

    " Activate or deactivate an existing email alias owned by a business in scope "
    setEmailIngestionAliasActive(id: UUID!, isActive: Boolean!): EmailIngestionAliasResult!
      @requiresAuth
      @requiresRole(role: "business_owner")

    " Add a rule that tags charges created from mail sent by the given address "
    createEmailIngestionSenderTagRule(
      input: CreateEmailIngestionSenderTagRuleInput!
    ): EmailIngestionSenderTagRuleResult! @requiresAuth @requiresRole(role: "business_owner")

    " Turn a sender tag rule on or off "
    setEmailIngestionSenderTagRuleActive(
      id: UUID!
      isActive: Boolean!
    ): EmailIngestionSenderTagRuleResult! @requiresAuth @requiresRole(role: "business_owner")

    " Delete a sender tag rule; returns false when no rule of the caller's business has this id "
    deleteEmailIngestionSenderTagRule(id: UUID!): Boolean!
      @requiresAuth
      @requiresRole(role: "business_owner")

    " Request a short-lived ingest control grant for a verified incoming message "
    requestIngestControl(input: IngestControlInput!): IngestControlResult!
      @requiresAuth
      @requiresRole(role: "gateway_control_plane")

    " Submit a parsed email extraction for v2 ingest (gateway_control_plane only) "
    ingestEmail(input: IngestEmailInput!): IngestEmailResult!
      @requiresAuth
      @requiresRole(role: "gateway_control_plane")
  }

  " Input for requesting a short-lived ingest control grant "
  input IngestControlInput {
    " Recipient alias the message was delivered to "
    recipientAlias: String!
    " RFC 2822 Message-ID header "
    messageId: String!
    " SHA-256 hex hash of the raw MIME message "
    rawMessageHash: String!
    " ISO-8601 timestamp the message was received (reserved for future replay-window validation) "
    receivedAt: String
    " Optional correlation ID for distributed tracing "
    correlationId: String
    " Sender evidence used to recognize the issuing business (issuer-selection runs server-side) "
    senderEvidence: SenderEvidenceInput
  }

  " Candidate sender addresses extracted by the gateway, used for business recognition "
  input SenderEvidenceInput {
    " From header address "
    from: String
    " From header display name, RFC 2047-decoded "
    fromDisplayName: String
    " Reply-To header address "
    replyTo: String
    " X-Original-From address "
    originalFrom: String
    " X-Original-Sender address — the relaying platform, when the message came through one "
    originalSender: String
    " X-Forwarded-To / Envelope-To address "
    forwardedTo: String
    " List-ID / Mailing-list marker, set when the message came through a mailing list "
    listId: String
    " Addresses identifying the mailing list itself (List-Post, Mailing-list, …) "
    listAddresses: [String!]
    " Quoted forwarded-header blocks recovered from the body, outermost first "
    forwardedBlocks: [ForwardedBlockInput!]
    " Sender addresses parsed from mailto links in the email body, in document order "
    issuerCandidates: [String!]
  }

  " A quoted \`---------- Forwarded message ---------\` header block found in the email body "
  input ForwardedBlockInput {
    " From address of the quoted block "
    from: String
    " From display name of the quoted block, RFC 2047-decoded "
    fromDisplayName: String
    " To addresses of the quoted block "
    to: [String!]
    " Subject of the quoted block "
    subject: String
  }

  " How the control step classified an incoming email "
  enum EmailClassificationKind {
    " Sent straight to the tenant by the issuer "
    DIRECT
    " Reached the tenant through a mailing list or an invoice-issuing platform "
    RELAYED
    " Manually forwarded into the ingest alias by a person at the tenant "
    FORWARDED
    " A copy of a document the tenant itself issued — not ingested "
    SELF_ISSUED
  }

  " Short-lived single-use ingest grant "
  type IngestGrant {
    id: UUID!
    jti: String!
    tenantId: String!
    action: String!
    expiresAt: String!
  }

  " Decision record returned when control is granted "
  type IngestControlDecision {
    id: UUID!
    tenantId: String!
    decisionId: String!
    auditId: String!
    grant: IngestGrant!
    " The recognized issuing business and its email-processing config; null when no business matched "
    businessEmailConfig: BusinessEmailConfig
    " How the email was classified; lets the gateway skip pointless treatment work "
    classification: EmailClassificationKind!
  }

  " Result of a requestIngestControl mutation: either a decision with a grant or an error "
  union IngestControlResult = IngestControlDecision | CommonError

  " Outcome of a v2 ingest operation "
  enum IngestOutcome {
    INSERTED
    DUPLICATE
    QUARANTINED
    REJECTED
    " Deliberately not ingested (e.g. a self-issued document); recorded, not a failure "
    IGNORED
  }

  " Successful (or idempotent) result of an ingestEmail operation "
  type IngestEmailSuccess {
    outcome: IngestOutcome!
    ingestId: UUID
    existingIngestId: UUID
    auditId: String!
    reasonCode: String
  }

  " Result of ingestEmail: outcome or internal error "
  union IngestEmailResult = IngestEmailSuccess | CommonError

  " Input for the v2 ingest endpoint "
  input IngestEmailInput {
    " JTI of the ingest grant from requestIngestControl "
    grantJti: String!
    " Gateway-supplied idempotency key "
    idempotencyKey: String!
    " Tenant ID from the grant (validated server-side) "
    tenantId: String!
    " RFC 2822 Message-ID header "
    messageId: String!
    " SHA-256 hex hash of the raw MIME message "
    rawMessageHash: String!
    " Optional correlation ID for distributed tracing "
    correlationId: String
    " Subject header of the email, used to build a human-readable charge description "
    subject: String
    " Sender (From header) address, used in the charge description "
    sender: String
    " ISO-8601 timestamp the message was received, used in the charge description "
    receivedAt: String
    " Extracted document metadata from MIME parsing "
    extractedDocuments: [ExtractedDocumentInput!]!
  }

  " Metadata for a single document extracted from the email "
  input ExtractedDocumentInput {
    " SHA-256 hash of the document content "
    hash: String!
    " Document size in bytes "
    sizeBytes: Int!
    " MIME type "
    mimeType: String!
    " Optional filename "
    filename: String
    " Base64-encoded document bytes (inline transport, Option B); omitted = metadata only "
    content: String
  }

  " configuration for business email processing "
  type BusinessEmailConfig {
    " id of the recognized business "
    businessId: UUID!
    " link patterns to look for in the email body; the documents behind matching links are fetched "
    internalEmailLinks: [String!]
    " true: the email body itself is rendered to a PDF document "
    emailBody: Boolean
    " attachment types to keep as documents; every type is kept when unset "
    attachments: [EmailAttachmentType!]
  }

  " An alias→business routing entry used to attribute incoming mail to a tenant "
  type EmailIngestionAlias {
    id: UUID!
    " The recipient alias incoming mail is addressed to (matched case-insensitively) "
    alias: String!
    " The business that owns mail delivered to this alias "
    ownerId: UUID!
    " Whether this alias currently routes mail; only one active alias may exist per address "
    isActive: Boolean!
    " When the alias was created, as an ISO-8601 UTC timestamp "
    createdAt: String!
    " When the alias was last changed, as an ISO-8601 UTC timestamp "
    updatedAt: String!
  }

  " Input for provisioning a new email alias "
  input CreateEmailIngestionAliasInput {
    " The recipient alias to route from "
    alias: String!
    " The business that should own mail delivered to this alias "
    businessId: UUID!
  }

  " Result of an email alias mutation: the alias or an error "
  union EmailIngestionAliasResult = EmailIngestionAlias | CommonError

  " Tags every charge created from incoming mail whose From address is senderEmail "
  type EmailIngestionSenderTagRule {
    id: UUID!
    " The business the rule belongs to "
    ownerId: UUID!
    " The sender address, normalized: lower-cased, without a +suffix "
    senderEmail: String!
    " The tag applied to the charge "
    tag: Tag!
    " Whether the rule applies to newly ingested mail "
    isActive: Boolean!
    createdAt: String!
    updatedAt: String!
  }

  " Input for adding a sender tag rule "
  input CreateEmailIngestionSenderTagRuleInput {
    " The From address to match (whoever sent or forwarded the email to the ingest alias) "
    senderEmail: String!
    " The tag to apply; must belong to the business "
    tagId: UUID!
    " The business the rule belongs to "
    businessId: UUID!
  }

  " Result of a sender tag rule mutation: the rule or an error "
  union EmailIngestionSenderTagRuleResult = EmailIngestionSenderTagRule | CommonError
`;
