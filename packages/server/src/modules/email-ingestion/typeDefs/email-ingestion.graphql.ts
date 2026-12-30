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

    " The log of email sent to a business's ingest address, newest first: who sent each email, its subject, whether it became a charge and, when it did not, why. Kept for 180 days "
    emailIngestionLog(
      " The business whose email log to read. It must be inside the caller's authorized business scope, otherwise the request is refused "
      businessId: UUID!
      " Narrow the log, e.g. to emails that did not become a charge "
      filter: EmailIngestionLogFilter
      " How many entries to return, 0 to 200 (default 50) "
      limit: Int = 50
      " How many entries to skip, for paging "
      offset: Int = 0
    ): EmailIngestionLogPage! @requiresAuth @requiresRole(role: "business_owner")
  }

  extend type Mutation {
    " Store the documents of an email received by the legacy mail listener, on a new charge "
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
    " Subject header of the email, recorded in the business's email log "
    subject: String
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
    " What the gateway's treatment step did with the email, recorded in the business's email log "
    treatment: EmailTreatmentSummaryInput
  }

  " What the gateway's treatment step did with an email: which sources produced documents and why the others did not. Carries no document bytes, body or link URLs "
  input EmailTreatmentSummaryInput {
    " True when treatment did nothing because the email is a copy of a document the business issued itself "
    skipped: Boolean
    " Set when the gateway could not read the email at all, so it found no attachments, body or sender "
    unreadable: EmailUnreadableReason
    " Attachments kept and dropped by the issuer's attachment-type allowlist, and those skipped for not being a PDF or an image "
    attachments: EmailTreatmentAttachmentsInput
    " Whether the email body was rendered to a PDF document "
    body: EmailTreatmentBodyStatus
    " What each internal link pattern configured on the issuer returned "
    internalLinks: [EmailTreatmentInternalLinkInput!]
    " Invoices and receipts fetched from Stripe-hosted invoice links in the body "
    stripe: EmailTreatmentStripeInput
  }

  " Attachments kept and dropped by treatment "
  input EmailTreatmentAttachmentsInput {
    kept: Int!
    dropped: Int!
    " MIME types of the dropped attachments "
    droppedTypes: [String!]
    " Attachments skipped before treatment because they are not a PDF or an image (a spreadsheet, a Word file, a calendar invite) "
    skipped: Int
    " File types of the skipped attachments: the file extension, or the MIME type when the file has none "
    skippedTypes: [String!]
  }

  " One internal link pattern and what fetching it gave "
  input EmailTreatmentInternalLinkInput {
    " The pattern as configured on the issuer "
    pattern: String!
    status: EmailTreatmentLinkStatus!
    " HTTP status of the response, for HTTP_ERROR "
    httpStatus: Int
    " Documents the link produced "
    documents: Int!
  }

  " Stripe documents fetched by treatment "
  input EmailTreatmentStripeInput {
    invoicesFound: Int!
    receiptLinksFound: Int!
    added: Int!
    failed: Boolean!
  }

  " Whether treatment rendered the email body to a PDF "
  enum EmailTreatmentBodyStatus {
    " The body was rendered and kept as a document "
    RENDERED
    " The issuer was recognized and its settings do not ask for the body "
    NOT_REQUESTED
    " The body was empty "
    EMPTY
    " Rendering the body failed "
    FAILED
    " Treatment was skipped for this email "
    SKIPPED
  }

  " Why the gateway could not read an email "
  enum EmailUnreadableReason {
    " The email is malformed and could not be parsed "
    PARSE_ERROR
    " The email is over 25 MB, has more than 10 PDF or image attachments, or its attachments add up to over 20 MB "
    OVERSIZE_MESSAGE
  }

  " What fetching one internal link pattern gave "
  enum EmailTreatmentLinkStatus {
    " A document was fetched "
    FETCHED
    " No link in the body matches the pattern "
    NOT_FOUND
    " The pattern or the matching link is not a valid http(s) URL "
    INVALID_URL
    " The link points at a private or local address and was not fetched "
    BLOCKED
    " The request failed or timed out "
    FETCH_FAILED
    " The server answered with an error status "
    HTTP_ERROR
    " The response is neither a PDF nor an HTML page "
    UNSUPPORTED_CONTENT
    " The response is larger than the size limit, or could not be read "
    TOO_LARGE
    " The response was empty, or the page could not be rendered "
    EMPTY
    " Fetching failed unexpectedly "
    FAILED
  }

  " Filter for the email log "
  input EmailIngestionLogFilter {
    " Only emails that need attention: quarantined, rejected, with no documents, failed on the server, or still unanswered 15 minutes after they arrived "
    problemsOnly: Boolean
  }

  " A page of the email log "
  type EmailIngestionLogPage {
    " Entries of this page, newest first "
    items: [EmailIngestionLogEntry!]!
    " Number of entries matching the filter, across all pages "
    totalCount: Int!
  }

  " One email sent to a business's ingest address and what happened to it "
  type EmailIngestionLogEntry {
    id: UUID!
    " The business whose ingest address received the email "
    ownerId: UUID!
    " The gateway's id for this delivery; quote it when asking support "
    correlationId: String
    " RFC 2822 Message-ID header "
    messageId: String!
    " When the email arrived "
    receivedAt: DateTime!
    " The From address: the issuer, or whoever forwarded the email "
    fromAddress: String
    " The From display name "
    fromName: String
    subject: String
    " How the email was classified "
    classification: EmailClassificationKind
    " The issuing business recognized from the sender addresses, if any "
    business: Business
    " What ingest did with the email; null while it has not answered "
    outcome: IngestOutcome
    " Why the email was not inserted, as a reason code (e.g. NO_DOCUMENTS, SELF_ISSUED, SERVER_ERROR) "
    reasonCode: String
    " Documents the gateway found in the email and sent to ingest "
    documentCount: Int
    " The charge the email created (or, for a duplicate, the charge of its first delivery) "
    chargeId: UUID
    " The charge the email created (or, for a duplicate, the charge of its first delivery) "
    charge: Charge
    " What the gateway's treatment step did: attachments kept, body rendered, links fetched "
    treatment: EmailTreatmentSummary
  }

  " What the gateway's treatment step did with an email "
  type EmailTreatmentSummary {
    " True when treatment did nothing because the email is a copy of a document the business issued itself "
    skipped: Boolean
    " Set when the gateway could not read the email at all, so it found no attachments, body or sender "
    unreadable: EmailUnreadableReason
    attachments: EmailTreatmentAttachments
    body: EmailTreatmentBodyStatus
    internalLinks: [EmailTreatmentInternalLink!]
    stripe: EmailTreatmentStripe
  }

  " Attachments kept and dropped by treatment "
  type EmailTreatmentAttachments {
    kept: Int!
    dropped: Int!
    " MIME types of the dropped attachments "
    droppedTypes: [String!]
    " Attachments skipped before treatment because they are not a PDF or an image "
    skipped: Int
    " File types of the skipped attachments: the file extension, or the MIME type when the file has none "
    skippedTypes: [String!]
  }

  " One internal link pattern and what fetching it gave "
  type EmailTreatmentInternalLink {
    pattern: String!
    status: EmailTreatmentLinkStatus!
    httpStatus: Int
    documents: Int!
  }

  " Stripe documents fetched by treatment "
  type EmailTreatmentStripe {
    invoicesFound: Int!
    receiptLinksFound: Int!
    added: Int!
    failed: Boolean!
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
