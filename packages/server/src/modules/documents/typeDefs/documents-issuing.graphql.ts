import { gql } from 'graphql-modules';

export default gql`
  extend type Client {
    " the VAT type to issue documents to this client with, deduced the same way as for document drafts: MIXED for a client in the business's own country that is not an exempt dealer, EXEMPT for any other client (such as a client abroad) "
    defaultDocumentVatType: DocumentVatType!
  }

  extend type Query {
    " A draft of the next document to issue for a charge, built from its bank transactions and its open issued documents. Nothing is issued or stored. The type is deduced: a receipt for an open invoice, an invoice-receipt for an open proforma or for transactions with no issued document, otherwise a proforma. The charge's counterparty must be a client with a Green Invoice id. Review the draft, then pass it to previewDocument or issueGreenInvoiceDocument. "
    newDocumentDraftByCharge(chargeId: UUID!): DocumentDraft!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Draft a new document out of an issued one. The type defaults to the one deduced from the document - a credit invoice for an invoice-receipt. A CREDIT_INVOICE draft cancels the document: allowed for an open invoice, or an open or closed invoice-receipt (Green Invoice issues those already closed). "
    newDocumentDraftByDocument(
      " A document that was issued through Green Invoice "
      documentId: UUID!
      " The type to draft. Omitted: deduced from the document "
      type: DocumentType
    ): DocumentDraft! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " What the business's client contracts are billed for one month: each contract's draft, and the documents already issued for it. Nothing is issued; pass the drafts of the contracts that are TO_ISSUE to issueGreenInvoiceDocuments "
    contractsBilling(
      " A date in the month being billed, normally its first day "
      issueMonth: TimelessDate!
    ): ContractsBilling! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " One draft per active client contract with a MONTHLY billing cycle, for billing the given month: the contract's document type, amount and currency, dated the first day of the following month and due at its end. Nothing is issued; pass the drafts to issueGreenInvoiceDocuments. Fails when a contract's client has no Green Invoice id "
    periodicalDocumentDrafts(
      " A date in the month being billed, normally its first day "
      issueMonth: TimelessDate!
    ): [DocumentDraft!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @deprecated(
        reason: "Use contractsBilling, which also tells which contracts were already billed for the month"
      )
    " As periodicalDocumentDrafts, but for the given contracts only, whatever their billing cycle or status. Contract ids that do not exist are skipped "
    periodicalDocumentDraftsByContracts(
      " A date in the month being billed, normally its first day "
      issueMonth: TimelessDate!
      contractIds: [UUID!]!
    ): [DocumentDraft!]! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])

    " A draft of the monthly document for one client, from its single active contract: the contract's document type, amount and currency, dated the first day of the month after issueMonth and due at that month's end. Fails when the client has no active contract or more than one, or has no Green Invoice id "
    clientMonthlyChargeDraft(
      " The client's business id "
      clientId: UUID!
      " A date in the month being billed, normally its first day "
      issueMonth: TimelessDate!
    ): DocumentDraft!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @deprecated(reason: "Use contractsBilling, or periodicalDocumentDraftsByContracts")
  }

  extend type Mutation {
    " Issues several documents (invoices, receipts, proformas) through the invoicing provider (Green Invoice) in one call. Each is issued as issueGreenInvoiceDocument does, with the email sent to the client and a new charge per document unless it links to an existing one. A document that says exactly what an issued one does (client, type, date, text and amount) is refused, so a batch sent twice bills nobody twice; one that was cancelled, or closed with no payment, can be issued again. Issuing a tax document cannot be undone; it can only be cancelled by a credit invoice. Always returns success true: check errors, which lists the documents that failed. "
    issueGreenInvoiceDocuments(
      " The documents to issue, normally reviewed drafts from contractsBilling "
      generateDocumentsInfo: [DocumentIssueInput!]!
    ): GenerateDocumentsResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true, external: true)
    " Issues one document (invoice, receipt, invoice-receipt, credit invoice or proforma) through the invoicing provider (Green Invoice) and stores it as a document on a charge. Issuing a tax document cannot be undone; it can only be cancelled by a credit invoice. Check the input with previewDocument first. Documents listed in input.linkedDocumentIds are closed when still open, or cancelled when input.linkType is CANCEL. The client must have a Green Invoice id. Returns the charge that holds the new document. Every failure after input validation is reported as the same generic error. "
    issueGreenInvoiceDocument(
      " The document to issue, normally a reviewed DocumentDraft "
      input: DocumentIssueInput!
      " Text of the email the provider sends with the document "
      emailContent: String
      " Whether the email carries the document as an attachment. Default true "
      attachment: Boolean
      " The charge to store the issued document on. Omitted: the charge of the first linked document, else a new charge "
      chargeId: UUID
      " true: the provider emails the document to the client. Default false: no email is sent "
      sendEmail: Boolean
    ): Charge!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true, external: true)
    " Renders the document that issueGreenInvoiceDocument would issue for the same input and returns it as a file. Nothing is issued or stored: although a mutation, it only asks the invoicing provider (Green Invoice) for a preview. Use it to check a draft before issuing it. "
    previewDocument(input: DocumentIssueInput!): FileScalar!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(external: true)
  }

  " The billing of a business's client contracts for one month "
  type ContractsBilling {
    id: ID!
    " first day of the month billed "
    issueMonth: TimelessDate!
    " the day the month's documents are dated: the first of the month after "
    documentsDate: TimelessDate!
    " how many contracts are still to be billed: those TO_ISSUE and those BLOCKED "
    outstandingCount: Int!
    " how many contracts are billed for the month, whether or not it was done: all but those NOT_DUE "
    dueCount: Int!
    " every active monthly contract, and the yearly ones whose term starts with the documents' month, or in the month billed while no document was issued for them. By client name "
    contracts: [ContractBilling!]!
  }

  " Where one contract stands in a month's billing "
  type ContractBilling {
    id: ID!
    contract: Contract!
    status: ContractBillingStatus!
    " the documents that bill the contract for the month, without those cancelled, or closed unpaid after another was issued: when ISSUED, normally one, and more mean the client was billed more than once; when UNCLEAR, the ones to look at "
    documents: [FinancialDocument!]!
    " the document to issue for the month; null when BLOCKED "
    draft: DocumentDraft
  }

  " Whether a contract was billed for a month. Told by the client's issued documents: what they say they are for, and their date "
  enum ContractBillingStatus {
    " no document was issued for the month "
    TO_ISSUE
    " a document was issued for the month "
    ISSUED
    " the client has a document of the same date whose text does not say what it is for, or its proforma for the month was closed with no payment. Look at it before issuing another "
    UNCLEAR
    " nothing to bill: the contract starts later, or has ended and is no longer billed "
    NOT_DUE
    " no document was issued, and none can be drafted: see Contract.issueBlocker "
    BLOCKED
  }

  " result type for issueGreenInvoiceDocuments"
  type GenerateDocumentsResult {
    " always true, even when some or all of the documents failed: check errors "
    success: Boolean!
    " one message per document that failed, starting with its client name or id; empty when every document was issued "
    errors: [String!]
  }

  " A proposed document to issue, ready to review and pass to previewDocument or issueGreenInvoiceDocument (it has the shape of DocumentIssueInput). A draft is computed on request and not stored "
  type DocumentDraft {
    description: String
    " remarks printed on the document. Drafts take them from the linked documents, the charge description, the contract or the client "
    remarks: String
    footer: String
    " the document type to issue "
    type: DocumentType!
    " document date, YYYY-MM-DD. Null lets the provider date the document on issue "
    date: String
    " payment due date, YYYY-MM-DD "
    dueDate: String
    " language the document is printed in "
    language: DocumentLanguage!
    currency: Currency!
    " VAT treatment of the document "
    vatType: DocumentVatType!
    discount: DocumentDiscount
    rounding: Boolean
    signed: Boolean
    maxPayments: Int
    " the client the document is issued to "
    client: Client
    " the income lines: the items billed "
    income: [DocumentIncomeRecord!]
    " the payments received, built from the charge's bank transactions "
    payment: [DocumentPaymentRecord!]
    " Green Invoice ids (not Accounter document ids) of the issued documents this one settles or cancels "
    linkedDocumentIds: [String!]
    linkedPaymentId: String
    " how the new document relates to linkedDocumentIds "
    linkType: DocumentLinkType
  }

  " One income line of a document: an item billed "
  type DocumentIncomeRecord {
    currency: Currency!
    currencyRate: Float
    " text of the line "
    description: String!
    itemId: String
    " unit price, in the line's currency "
    price: Float!
    quantity: Float!
    vatRate: Float
    " VAT treatment of the line "
    vatType: DocumentVatType!
  }

  " One payment received against a document. Drafts build one per bank transaction of the charge "
  type DocumentPaymentRecord {
    currency: Currency!
    currencyRate: Float
    " payment date, YYYY-MM-DD. Drafts use the transaction's debit date, else its event date "
    date: String
    " amount paid, in the payment's currency "
    price: Float!
    " payment method "
    type: PaymentType!
    " bank of a wire transfer. Drafts fill in the bank number "
    bankName: String
    " bank branch number of a wire transfer "
    bankBranch: String
    " bank account number of a wire transfer "
    bankAccount: String
    chequeNum: String
    " drafts fill in the id of the financial account the payment arrived in "
    accountId: String
    " drafts fill in the id of the bank transaction the payment comes from "
    transactionId: String
    " credit card brand of a credit card payment "
    cardType: DocumentPaymentRecordCardType
    " card number of a credit card payment. Drafts fill in the card account number "
    cardNum: String
    " number of payments a credit card payment is split into. Drafts set 1 "
    numPayments: Int
    firstPayment: Float
  }

  " document discount info "
  type DocumentDiscount {
    amount: Float!
    type: DocumentDiscountType!
  }

  " document language enum "
  enum DocumentLanguage {
    ENGLISH
    HEBREW
  }

  " VAT treatment of a document or of an income line, as the invoicing provider (Green Invoice) defines it. Drafts use MIXED for a local client that is not an exempt dealer and EXEMPT for any other client "
  enum DocumentVatType {
    DEFAULT
    EXEMPT
    MIXED
  }

  " discount type enum "
  enum DocumentDiscountType {
    " a fixed amount "
    SUM
    " a percentage "
    PERCENTAGE
  }

  " Payment method of a document payment record. Drafts use WIRE_TRANSFER for a bank account transaction, CREDIT_CARD for a card transaction and OTHER otherwise "
  enum PaymentType {
    TAX_DEDUCTION
    CASH
    CHEQUE
    CREDIT_CARD
    WIRE_TRANSFER
    PAYPAL
    OTHER_DEDUCTION
    PAYMENT_APP
    OTHER
  }

  " How a document being issued relates to the documents in linkedDocumentIds "
  enum DocumentLinkType {
    " the new document settles the linked documents: those still open are closed "
    LINK
    " the new document cancels the linked documents. Only a credit invoice may use it "
    CANCEL
  }

  " card type enum "
  enum DocumentPaymentRecordCardType {
    UNKNOWN
    ISRACARD
    VISA
    MASTERCARD
    AMERICAN_EXPRESS
    DINERS
  }

  " The document to preview or issue through the invoicing provider (Green Invoice). It has the shape of DocumentDraft, so a draft can be passed back after review. Fields not described here are sent to the provider as given "
  input DocumentIssueInput {
    description: String
    " Remarks printed on the document "
    remarks: String
    footer: String
    " The document type to issue "
    type: DocumentType!
    " Document date, YYYY-MM-DD. Omitted: the provider dates the document on issue "
    date: String
    " Payment due date, YYYY-MM-DD "
    dueDate: String
    " Language the document is printed in "
    language: DocumentLanguage!
    currency: Currency!
    " VAT treatment of the document "
    vatType: DocumentVatType!
    discount: DocumentDiscountInput
    rounding: Boolean
    signed: Boolean
    maxPayments: Int
    " The client the document is issued to "
    client: DocumentClientInput
    " The income lines: the items billed "
    income: [DocumentIncomeRecordInput!]
    " The payments received, for a receipt or an invoice-receipt "
    payment: [DocumentPaymentRecordInput!]
    " Green Invoice ids (not Accounter document ids) of the issued documents this one settles or cancels, as IssuedDocumentInfo.externalId returns them "
    linkedDocumentIds: [String!]
    linkedPaymentId: String
    " How the new document relates to linkedDocumentIds. CANCEL is accepted for a CREDIT_INVOICE only "
    linkType: DocumentLinkType
  }

  " discount input "
  input DocumentDiscountInput {
    amount: Float!
    type: DocumentDiscountType!
  }

  " The client a document is issued to. Only id selects the client; the other fields set the client details shown on this document "
  input DocumentClientInput {
    country: CountryCode
    " Recipients of the document email when it is sent. Omitted or empty: the client's emails in Green Invoice "
    emails: [String!]
    " The client's business id in Accounter. The client must have a Green Invoice id "
    id: UUID!
    name: String
    phone: String
    taxId: String
    " ignored "
    self: Boolean
    address: String
    city: String
    zipCode: String
    fax: String
    mobile: String
    " ignored "
    add: Boolean
  }

  " One income line of a document to issue: an item billed "
  input DocumentIncomeRecordInput {
    amount: Float
    amountTotal: Float
    catalogNum: String
    currency: Currency!
    currencyRate: Float
    " Text of the line "
    description: String!
    itemId: String
    " Unit price, in the line's currency "
    price: Float!
    quantity: Float!
    vat: Float
    vatRate: Float
    " VAT treatment of the line "
    vatType: DocumentVatType!
  }

  " One payment received against the document to issue "
  input DocumentPaymentRecordInput {
    currency: Currency!
    currencyRate: Float
    " Payment date, YYYY-MM-DD "
    date: String
    " Amount paid, in the payment's currency "
    price: Float!
    " Payment method "
    type: PaymentType!
    bankName: String
    bankBranch: String
    bankAccount: String
    chequeNum: String
    accountId: String
    transactionId: String
    cardType: DocumentPaymentRecordCardType
    cardNum: String
    numPayments: Int
    firstPayment: Float
  }

  extend type ChargeMetadata {
    " The income payments of the charge that no receipt covers yet, oldest first: the ones a receipt is still to be issued for. A charge paid in parts gets a receipt per payment, so it can have a receipt and still be waiting for another. The owner's receipts are matched against the payments in their currency, oldest payment first; a receipt in another currency counts as covering the whole charge. Empty for a charge that is not income "
    paymentsAwaitingReceipt: [Transaction!]!
  }
`;
