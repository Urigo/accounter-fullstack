import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The screens and reports of the government authorities' systems that Accounter can hold a snapshot of: the VAT account status, query 137 of the income tax collection system, an assessment notice and so on. Each says where it is found, how it is exported, where its rows go and how old its newest snapshot may get. Read this before loading a snapshot. "
    authorityViews: [AuthorityView!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " The files a business has at the government authorities (VAT, income tax, withholding, National Insurance, the Companies Registrar record), each with what the authority holds against what the books say: the balance, the reports of each period, the payments against the bank, and the details on record. Use this to see where the Tax Authority and the books disagree. "
    authorityAccounts(
      " the business; omit for the active one "
      ownerId: UUID
    ): [AuthorityAccount!]! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " One file at an authority by its id. Null when there is none or it is not the caller's to see. "
    authorityAccount(id: UUID!): AuthorityAccount
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " One snapshot with its rows and the result of its check. A draft is read this way before it is confirmed. "
    authoritySnapshot(id: UUID!): AuthoritySnapshot
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " What has to be exported from the authorities' systems now: the views that were never loaded and those whose newest snapshot is too old, with where each is found. This is the list to send to the representative (the accountant who has access to the Tax Authority's systems). "
    authorityExportRequests(
      " the business; omit for the active one "
      ownerId: UUID
    ): [AuthorityExportRequest!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " The exported file a snapshot was read from, as it was received. "
    authoritySnapshotFile(id: UUID!): AuthoritySnapshotFileContent
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Record a file the business has at an authority, or change its details: the file number and how often the business reports on it. A business has one file of each kind. Omitted fields keep their value. "
    saveAuthorityAccount(input: AuthorityAccountInput!): AuthorityAccount!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Load what an authority showed on a date as a draft snapshot: the rows of one view (see authorityViews), typed or read off an exported page, with the totals printed on the page. Nothing counts until a person confirms the draft. The answer carries the result of the view's check, which holds the rows against the printed totals. Amounts are signed from the side of the business: positive is what it owes the authority, and a payment it made is negative. "
    loadAuthoritySnapshot(input: AuthoritySnapshotInput!): AuthoritySnapshot!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Replace the rows of a draft snapshot, to correct what was misread. A confirmed snapshot never changes: load a new one instead. "
    replaceAuthoritySnapshotRows(id: UUID!, input: AuthoritySnapshotRowsInput!): AuthoritySnapshot!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Read an exported page (a PDF or a picture) of one view and store what it says as a draft snapshot, with the file. The reading can be wrong, so the draft has to be reviewed and confirmed by a person. "
    readAuthorityDocument(
      input: ReadAuthorityDocumentInput!
      file: FileScalar!
    ): AuthoritySnapshot! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Confirm a draft snapshot, so that its rows count. Refused while the rows do not pass the check of their view. A confirmed snapshot of a view that shows a state replaces the one before it, which is kept. "
    confirmAuthoritySnapshot(id: UUID!): AuthoritySnapshot!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Remove a draft snapshot with its rows and file. Returns false when there is no such draft. A confirmed snapshot cannot be removed. "
    discardAuthoritySnapshot(id: UUID!): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
    " Decide about a difference between an authority and the books: explain it, say that it was booked, or say that it was raised with the authority. The decision is written for the difference as it is now, and the difference opens again when the amounts move. "
    resolveAuthorityDifference(input: ResolveAuthorityDifferenceInput!): AuthorityDifference!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Take back the decision about a difference, so that it is open again. Returns false when there was none. "
    reopenAuthorityDifference(accountId: UUID!, subjectKey: String!): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Fetch the record of the active business from the open data of the Companies Registrar now and store it as a snapshot. Returns null when the business has no corporation number or the registrar does not list it. "
    refreshCompanyRegistryRecord: AuthoritySnapshot
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
  }

  " a kind of file a business has at a government authority "
  enum AuthorityAccountKind {
    VAT
    INCOME_TAX
    " tax the business withholds from salaries and payments, and reports on its deductions file "
    WITHHOLDING
    NATIONAL_INSURANCE
    " what the Companies Registrar has on record about the company "
    COMPANY_RECORD
  }

  " a government authority "
  enum Authority {
    TAX_AUTHORITY
    NATIONAL_INSURANCE_INSTITUTE
    COMPANIES_REGISTRAR
  }

  " how often a business reports on a file "
  enum AuthorityReportingFrequency {
    MONTHLY
    BI_MONTHLY
  }

  " the kind of rows a view holds "
  enum AuthorityRowTarget {
    BALANCE_LINES
    EVENTS
    FILINGS
    NOTICES
    FACTS
  }

  " whether a view shows the whole picture as of its date, or adds to what earlier exports showed "
  enum AuthorityViewMode {
    " the newest confirmed snapshot replaces the one before it "
    STATE
    " every export adds rows; a row that two exports carry counts once "
    CUMULATIVE
  }

  " where a snapshot stands "
  enum AuthoritySnapshotStatus {
    " loaded and not yet confirmed by a person; its rows do not count "
    DRAFT
    CONFIRMED
    " confirmed once, and since replaced by a newer snapshot of the same view "
    REPLACED
  }

  " how the rows of a snapshot got into Accounter "
  enum AuthorityCaptureMethod {
    TYPED
    " read off an exported page by Accounter "
    DOCUMENT_READING
    FILE_IMPORT
    " fetched by Accounter from a source that is open to it "
    API
  }

  " what a movement on a file is, whatever the authority's code for it "
  enum AuthorityEventMeaning {
    " a report or an assessment that raised what the business owes "
    CHARGE
    " a report that lowered what the business owes, such as input tax "
    CREDIT
    " money the business paid the authority "
    PAYMENT
    " money the authority paid the business "
    REFUND
    " a balance the authority moved between two files of the business "
    OFFSET
    FINE
    INTEREST
    " an amended report or a correction "
    ADJUSTMENT
    OTHER
  }

  " which version of a report a row is "
  enum AuthorityFilingVersion {
    ORIGINAL
    AMENDED
    " figures the authority set itself, in place of a report "
    SET_BY_AUTHORITY
  }

  " where a figure of the authority stands against the books "
  enum AuthorityDifferenceStatus {
    " the same, within a shekel "
    MATCH
    " different, and nobody decided about it yet "
    OPEN
    EXPLAINED
    BOOKED
    RAISED_WITH_AUTHORITY
    " the books have nothing to hold the authority's figure against "
    NOT_COMPARED
  }

  " what a person decided about a difference "
  enum AuthorityResolutionKind {
    " the difference is understood and stays "
    EXPLAINED
    " the books were corrected or are about to be; link the charge when there is one "
    BOOKED
    " the authority is wrong, and it was told "
    RAISED_WITH_AUTHORITY
  }

  " what stands out about the report of a period "
  enum AuthorityPeriodFlag {
    " the period has not ended, so no report is expected yet "
    NOT_ENDED
    " the period ended and the authority's reports of the year do not show it "
    NOT_AT_AUTHORITY
    " the authority expects a report for the period and has none "
    NOT_FILED
    FILED_LATE
    AMENDED
    SET_BY_AUTHORITY
  }

  " what stands next to a movement the authority shows "
  enum AuthorityEventMatchKind {
    " a movement in the bank "
    BANK
    " a movement of the opposite amount on another file of the business "
    OFFSET
    " nothing is expected next to it: it is the authority's record of a report "
    NOT_EXPECTED
    " nothing was found "
    NONE
  }

  " why an export is due "
  enum AuthorityExportRequestReason {
    NEVER_LOADED
    TOO_OLD
  }

  " a screen or report of an authority's system that Accounter can hold a snapshot of "
  type AuthorityView {
    " the name to load a snapshot under "
    key: String!
    accountKind: AuthorityAccountKind!
    " the kinds of rows a snapshot of this view carries "
    targets: [AuthorityRowTarget!]!
    mode: AuthorityViewMode!
    title: String!
    " the system and the query or screen it is exported from "
    location: String!
    " how it leaves the authority's system "
    exportFormat: String!
    " true when Accounter fetches it itself and nobody has to export it "
    automatic: Boolean!
    " days after which the newest snapshot is too old; null when the view is only exported when something happens "
    maxAgeDays: Int
    " the first export has to cover every year since the file was opened "
    needsHistory: Boolean!
    " false while nobody has seen a real export of this view, so its fields are assumed "
    shapeConfirmed: Boolean!
    " the forms a report row of this view can be of; empty when the view holds no reports "
    forms: [String!]!
  }

  " a file a business has at a government authority, with what the authority holds against the books "
  type AuthorityAccount {
    id: UUID!
    ownerId: UUID!
    kind: AuthorityAccountKind!
    authority: Authority!
    " the number of the file at the authority "
    fileNumber: String
    reportingFrequency: AuthorityReportingFrequency
    note: String
    " the headline: the balance, how many differences are open and how many exports are due "
    summary: AuthorityAccountSummary!
    " what the business owes on this file according to the authority and according to the books "
    balance: AuthorityBalanceComparison!
    " the reports of one year, period by period, against what the books say each should be "
    periods(
      " the calendar year; omit for the newest year the authority holds reports of "
      year: Int
    ): AuthorityPeriods!
    " the movements the authority shows on the file, with the bank movement that stands for each payment and refund "
    events: AuthorityEvents!
    " the details the authority has on record, next to the same details in Accounter "
    facts: [AuthorityFact!]!
    " the letters, demands and certificates the authority issued "
    notices: [AuthorityNotice!]!
    " the annual reports and assessments the authority holds, by tax year "
    annualFilings: [AuthorityAnnualFiling!]!
    " every snapshot of this file, newest first, drafts and replaced ones included "
    snapshots: [AuthoritySnapshot!]!
  }

  " the headline of a file at an authority "
  type AuthorityAccountSummary {
    " the date of the newest confirmed snapshot "
    lastSnapshotDate: TimelessDate
    " the date the authority's balance is of "
    balanceDate: TimelessDate
    " what the business owes according to the authority; negative is in its favour "
    authorityBalance: Float
    " what the business owes according to the books on the same date "
    booksBalance: Float
    balanceStatus: AuthorityDifferenceStatus!
    " how many differences nobody decided about: the balance, payments, fines and interest, details and demands. The reports of each period are counted on their own (see periods). "
    openDifferences: Int!
    " snapshots that were loaded and wait to be confirmed "
    draftSnapshots: Int!
    " views of this file whose export is due "
    dueExports: Int!
  }

  " a figure of the authority against the same figure in the books "
  type AuthorityDifference {
    " what the difference is about; pass it to resolveAuthorityDifference "
    subjectKey: String!
    status: AuthorityDifferenceStatus!
    " the authority's figure less the books'; null when nothing was compared or the figures are not amounts "
    difference: Float
    " true when a decision was made for another difference than the one that stands now "
    reopened: Boolean!
    " the decision about it, also when it no longer holds "
    resolution: AuthorityResolution
  }

  " what a person decided about a difference "
  type AuthorityResolution {
    kind: AuthorityResolutionKind!
    note: String!
    " the difference the decision was written for "
    difference: Float
    authorityValue: String
    booksValue: String
    " the charge that booked it "
    chargeId: UUID
    resolvedAt: DateTime!
  }

  " what the business owes on a file: the authority against the books "
  type AuthorityBalanceComparison {
    " the id of the file "
    id: UUID!
    " the date the authority's balance is of, which the books are read on too "
    asOfDate: TimelessDate
    authorityBalance: Float
    " the balance of the authority's account in the ledger on that date; positive is what the business owes "
    booksBalance: Float
    " why the books have no balance to compare, as a sentence "
    booksNote: String
    difference: AuthorityDifference!
    " the balance summaries that stand, the newest first, which is the one compared "
    summaries: [AuthorityBalanceSummary!]!
  }

  " one balance summary as the authority showed it "
  type AuthorityBalanceSummary {
    " the id of the snapshot "
    id: UUID!
    view: AuthorityView!
    asOfDate: TimelessDate!
    total: Float!
    lines: [AuthorityBalanceLine!]!
  }

  " a line of a balance summary: what the business owes for a year or a topic "
  type AuthorityBalanceLine {
    id: UUID!
    taxYear: Int
    topicCode: String
    topicLabel: String
    charge: Float
    interestAndLinkage: Float
    fines: Float
    reliefs: Float
    payments: Float
    " positive is what the business owes "
    balance: Float!
  }

  " the reports of one year on a file, period by period "
  type AuthorityPeriods {
    " the id of the file and the year "
    id: ID!
    year: Int!
    " the years the authority holds reports of, newest first "
    years: [Int!]!
    " the form the periods are reported on; null when this file has no periodic report "
    form: String
    frequency: AuthorityReportingFrequency
    rows: [AuthorityPeriod!]!
    " how many periods of the year have a difference nobody decided about "
    openDifferences: Int!
  }

  " the report of one period: the authority against the books "
  type AuthorityPeriod {
    periodFrom: TimelessDate!
    periodTo: TimelessDate!
    " the amount due for the period according to the authority; negative is a refund "
    authorityAmount: Float
    " the amount due according to the books as they are now "
    booksAmount: Float
    " why the books have no figure, or what is partial about it, as a sentence "
    booksNote: String
    " the figures of the report, each with the authority's value and the books' "
    figures: [AuthorityFigure!]!
    filed: Boolean
    filedAt: TimelessDate
    daysLate: Int
    version: AuthorityFilingVersion
    flags: [AuthorityPeriodFlag!]!
    difference: AuthorityDifference!
  }

  " one figure of a report "
  type AuthorityFigure {
    name: String!
    authority: Float
    books: Float
  }

  " the movements an authority shows on a file, against the bank "
  type AuthorityEvents {
    " the id of the file "
    id: UUID!
    " every movement once, newest first "
    rows: [AuthorityEvent!]!
    " movements in the bank with this authority that no row of the authority stands for "
    bankOnly: [AuthorityBankMovement!]!
    " the dates between which the bank was searched "
    coveredFrom: TimelessDate
    coveredTo: TimelessDate
    " why the bank was not searched, as a sentence "
    bankNote: String
  }

  " a movement on a file at an authority "
  type AuthorityEvent {
    id: UUID!
    fingerprint: String!
    valueDate: TimelessDate
    registrationDate: TimelessDate
    " the reporting period it belongs to, as YYYY-MM or YYYY "
    period: String
    taxYear: Int
    topicCode: String
    topicLabel: String
    " the code of the movement as the authority gives it "
    eventCode: String
    eventLabel: String
    meaning: AuthorityEventMeaning!
    " positive is what the business owes, negative is in its favour "
    amount: Float!
    reference: String
    matchKind: AuthorityEventMatchKind!
    " the bank movement that stands for this payment or refund "
    bankMovement: AuthorityBankMovement
    " the file the other side of an offset is on "
    offsetAccountKind: AuthorityAccountKind
    difference: AuthorityDifference!
  }

  " a movement in the bank between the business and an authority "
  type AuthorityBankMovement {
    " the id of the bank transaction "
    id: UUID!
    chargeId: UUID
    date: TimelessDate!
    " negative is money that left the account "
    amount: Float!
    description: String
    " set for a movement no row of the authority stands for "
    difference: AuthorityDifference
  }

  " a detail an authority has on record, next to the same detail in Accounter "
  type AuthorityFact {
    key: String!
    label: String!
    " false when the authority gave a detail the comparison does not know; it is shown as given "
    known: Boolean!
    authorityValue: String
    " the date of the snapshot the authority's value is from "
    asOfDate: TimelessDate
    validFrom: TimelessDate
    booksValue: String
    " whether Accounter holds this detail at all "
    hasBooksSide: Boolean!
    difference: AuthorityDifference!
  }

  " a letter, demand or certificate an authority issued "
  type AuthorityNotice {
    id: UUID!
    fingerprint: String!
    noticeType: String!
    period: String
    taxYear: Int
    amount: Float
    state: String
    issuedAt: TimelessDate
    dueAt: TimelessDate
    reference: String
    " open while the letter demands an amount and nobody decided about it "
    difference: AuthorityDifference!
  }

  " an annual report or an assessment as the authority holds it "
  type AuthorityAnnualFiling {
    filingKey: String!
    form: String!
    taxYear: Int
    filed: Boolean
    transmittedAt: TimelessDate
    filedAt: TimelessDate
    version: AuthorityFilingVersion!
    " the kind of assessment the year stands under, as the authority names it "
    assessmentType: String
    daysLate: Int
    amountDue: Float
    reference: String
    " the figures of the report; the books have a value where Accounter holds the same figure "
    figures: [AuthorityFigure!]!
    " why the books have nothing to hold it against, as a sentence "
    booksNote: String
    difference: AuthorityDifference!
  }

  " one capture of one view of an authority's system on one date "
  type AuthoritySnapshot {
    id: UUID!
    accountId: UUID!
    accountKind: AuthorityAccountKind!
    view: AuthorityView!
    " the date the authority showed this on "
    asOfDate: TimelessDate!
    periodFrom: TimelessDate
    periodTo: TimelessDate
    status: AuthoritySnapshotStatus!
    captureMethod: AuthorityCaptureMethod!
    note: String
    createdAt: DateTime!
    confirmedAt: DateTime
    " the total balance printed on the page, or the balance its movements end at "
    printedBalance: Float
    " the balance the movements of the page start from "
    printedOpeningBalance: Float
    rowCount: Int!
    " whether the rows add up to what the page prints; a snapshot that fails cannot be confirmed "
    check: AuthoritySnapshotCheck!
    rows: AuthoritySnapshotRows!
    " the exported files the snapshot was read from "
    files: [AuthoritySnapshotFile!]!
  }

  " the result of holding the rows of a snapshot against the totals printed on its page "
  type AuthoritySnapshotCheck {
    passed: Boolean!
    issues: [AuthoritySnapshotCheckIssue!]!
  }

  " one thing that is wrong with the rows of a snapshot "
  type AuthoritySnapshotCheckIssue {
    code: String!
    " a whole sentence "
    message: String!
    " the place of the row among the rows of its kind, from 0 "
    row: Int
    expected: Float
    actual: Float
  }

  " the rows of a snapshot, by kind; a view fills the kinds it holds "
  type AuthoritySnapshotRows {
    balanceLines: [AuthorityBalanceLine!]!
    events: [AuthoritySnapshotEvent!]!
    filings: [AuthoritySnapshotFiling!]!
    notices: [AuthoritySnapshotNotice!]!
    facts: [AuthoritySnapshotFact!]!
  }

  " a movement as one snapshot carries it "
  type AuthoritySnapshotEvent {
    id: UUID!
    valueDate: TimelessDate
    registrationDate: TimelessDate
    period: String
    taxYear: Int
    topicCode: String
    topicLabel: String
    eventCode: String
    eventLabel: String
    meaning: AuthorityEventMeaning!
    amount: Float!
    reference: String
  }

  " a report as one snapshot carries it "
  type AuthoritySnapshotFiling {
    id: UUID!
    form: String!
    periodFrom: TimelessDate
    periodTo: TimelessDate
    taxYear: Int
    required: Boolean
    filed: Boolean
    transmittedAt: TimelessDate
    filedAt: TimelessDate
    version: AuthorityFilingVersion!
    assessmentType: String
    daysLate: Int
    figures: [AuthorityFigureValue!]!
    amountDue: Float
    reference: String
  }

  " a named figure of a report "
  type AuthorityFigureValue {
    name: String!
    value: Float!
  }

  " a letter as one snapshot carries it "
  type AuthoritySnapshotNotice {
    id: UUID!
    noticeType: String!
    period: String
    taxYear: Int
    amount: Float
    state: String
    issuedAt: TimelessDate
    dueAt: TimelessDate
    reference: String
  }

  " a detail as one snapshot carries it "
  type AuthoritySnapshotFact {
    id: UUID!
    key: String!
    value: String!
    validFrom: TimelessDate
  }

  " an exported file a snapshot was read from "
  type AuthoritySnapshotFile {
    id: UUID!
    fileName: String!
    mimeType: String!
    sizeBytes: Int!
    createdAt: DateTime!
  }

  " an exported file with its bytes "
  type AuthoritySnapshotFileContent {
    id: UUID!
    fileName: String!
    mimeType: String!
    " the file, base64 encoded "
    contentBase64: String!
  }

  " an export that is due "
  type AuthorityExportRequest {
    " the key of the view "
    id: ID!
    view: AuthorityView!
    reason: AuthorityExportRequestReason!
    " the date of the newest confirmed snapshot "
    lastAsOfDate: TimelessDate
    " how many days past its age limit the newest snapshot is "
    daysOverdue: Int
    " true when the export has to cover every year since the file was opened "
    wholeHistory: Boolean!
  }

  " a file of the business at an authority "
  input AuthorityAccountInput {
    kind: AuthorityAccountKind!
    " the number of the file at the authority; an empty string clears it "
    fileNumber: String
    " how often the business reports on it; decides which periods a year is expected to have "
    reportingFrequency: AuthorityReportingFrequency
    note: String
  }

  " what an authority showed on a date: the rows of one view "
  input AuthoritySnapshotInput {
    " the kind of file the view belongs to; the file is recorded when the business has none of this kind yet "
    accountKind: AuthorityAccountKind!
    " which screen or report this is, from authorityViews "
    viewKey: String!
    " how the rows were captured; TYPED when omitted "
    captureMethod: AuthorityCaptureMethod
    rows: AuthoritySnapshotRowsInput!
  }

  " the header and the rows of a snapshot; give the kinds of rows the view holds "
  input AuthoritySnapshotRowsInput {
    " the date the authority showed this on "
    asOfDate: TimelessDate!
    " the period the export covers, when it covers one "
    periodFrom: TimelessDate
    periodTo: TimelessDate
    " the total balance printed on the page, or the balance its movements end at; the rows are checked against it "
    printedBalance: Float
    " the balance the movements of the page start from; zero when omitted "
    printedOpeningBalance: Float
    note: String
    balanceLines: [AuthorityBalanceLineInput!]
    events: [AuthorityEventInput!]
    filings: [AuthorityFilingInput!]
    notices: [AuthorityNoticeInput!]
    facts: [AuthorityFactInput!]
  }

  " a line of a balance summary; positive amounts are what the business owes "
  input AuthorityBalanceLineInput {
    taxYear: Int
    topicCode: String
    topicLabel: String
    charge: Float
    interestAndLinkage: Float
    fines: Float
    reliefs: Float
    payments: Float
    balance: Float!
  }

  " a movement on a file "
  input AuthorityEventInput {
    valueDate: TimelessDate
    registrationDate: TimelessDate
    " the reporting period it belongs to, as YYYY-MM or YYYY "
    period: String
    taxYear: Int
    topicCode: String
    topicLabel: String
    " the code of the movement as the authority gives it "
    eventCode: String
    eventLabel: String
    " what the movement is; when omitted it is taken from the code, and OTHER when the code is not known "
    meaning: AuthorityEventMeaning
    " positive is what the business owes (a charge, a fine); a payment it made or a credit is negative "
    amount: Float!
    reference: String
  }

  " a report as the authority holds it "
  input AuthorityFilingInput {
    " the form, one of the forms of the view "
    form: String!
    periodFrom: TimelessDate
    periodTo: TimelessDate
    taxYear: Int
    " whether the authority expects a report for the period "
    required: Boolean
    filed: Boolean
    transmittedAt: TimelessDate
    filedAt: TimelessDate
    " ORIGINAL when omitted "
    version: AuthorityFilingVersion
    assessmentType: String
    daysLate: Int
    " the figures of the report. A VAT report takes outputTax, inputTaxEquipment and inputTaxOther; an assessment takes tax, taxableIncome, paymentsOnAccount, withholdingCredits, interestAndLinkage and balance; an advance takes turnover and ratePercent "
    figures: [AuthorityFigureInput!]
    " the amount due for the period; negative is a refund "
    amountDue: Float
    reference: String
  }

  " a named figure of a report "
  input AuthorityFigureInput {
    name: String!
    value: Float!
  }

  " a letter, demand or certificate "
  input AuthorityNoticeInput {
    noticeType: String!
    period: String
    taxYear: Int
    amount: Float
    state: String
    issuedAt: TimelessDate
    dueAt: TimelessDate
    reference: String
  }

  " a detail the authority has on record "
  input AuthorityFactInput {
    " the name of the detail, such as mailing_address or advance_rate_percent; any name is kept, and the known ones are compared with Accounter "
    key: String!
    value: String!
    validFrom: TimelessDate
  }

  " an exported page to read "
  input ReadAuthorityDocumentInput {
    accountKind: AuthorityAccountKind!
    " which screen or report the page is, from authorityViews "
    viewKey: String!
    " the date the authority showed it on, when the page does not print one "
    asOfDate: TimelessDate
    note: String
  }

  " a decision about a difference "
  input ResolveAuthorityDifferenceInput {
    accountId: UUID!
    " from AuthorityDifference.subjectKey "
    subjectKey: String!
    kind: AuthorityResolutionKind!
    " why; shown next to the difference from now on "
    note: String!
    " the charge that booked the difference "
    chargeId: UUID
  }
`;
