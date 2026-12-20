import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Where a business stands on the opening balance step (step 03) of the annual audit, the year-end checklist an accountant works through before filing. The status is derived on each call from the admin context (first year in Accounter, date established) and, for a business that migrated in, from whether an opening balance charge exists. It is not the saved status of the step: read that from annualAuditStepStatuses "
    annualAuditOpeningBalanceStatus(
      " the business whose charges are searched for the balance charge, and the prefix of the result ID. The classification itself always uses the request's business settings, so pass the request's business "
      ownerId: UUID!
      " the audited tax year "
      year: Int!
    ): AnnualAuditOpeningBalanceStatusInfo!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])

    " The saved statuses of the annual audit steps of a business and tax year. Only steps that were saved at least once are returned, in no fixed order; a step that is absent has not been touched. Step 05 holds the working dynamic report templates and step 09 the final, locked ones, in evidence "
    annualAuditStepStatuses(
      " the business; rows of a business you cannot access are not returned "
      ownerId: UUID!
      " the audited tax year "
      year: Int!
    ): [AnnualAuditStepStatusInfo!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])

    " The company and year setup step (step 0) of the annual audit: every company or year fact the annual forms (1214, 1342, 6111, 901a, 973) share that is missing, invalid or inconsistent for the audited year, each with the screen it is edited on. A shared fact has one home (the business, the admin business, the tax incentive regimes, the shareholders, a yearly form profile); an override in a form profile that differs from that home is reported as drift. Derived on each call, nothing is saved "
    annualAuditSetupChecks(
      " the business; an explicit one must be within your read scope, with you as its owner or accountant "
      ownerId: UUID!
      " the audited tax year "
      year: Int!
    ): AnnualAuditSetupChecks!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " The cut-off and accruals step (step 3a) of the annual audit. Two parts: the four accrual accounts of the admin context (expenses to pay, expenses in advance, income to collect, income in advance) at the end of the audited year against the end of the year before, from the ledger, with a flag on a large swing and the charges behind each balance; and the bills dated in the first months after year end (expense and income invoices and receipts), which may belong to it under the accrual basis, each with whether its charge already spreads a share into the audited year. Derived on each call from the ledger, the documents, the charges' years of relevance and the step's saved review notes "
    annualAuditCutoff(
      " the business; an explicit one must be within your read scope, with you as its owner or accountant "
      ownerId: UUID!
      " the audited tax year "
      year: Int!
      " how many months after year end are searched for bills, 1 to 12; default 2 "
      monthsAfterYearEnd: Int
      " a balance change of more than this share of last year's balance is a swing, 0.5 meaning 50%; default 0.5 "
      swingRatio: Float
      " ...when the change is also more than this amount in the local currency; default 10000 "
      swingMinimumAmount: Float
    ): AnnualAuditCutoff! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Saves, or clears, a review decision of the cut-off and accruals step (step 3a) in the step's evidence: a bill after year end dismissed with a note (it does not belong to the audited year), or a large swing of an accrual account acknowledged with a note. A swing acknowledgement holds the balances it was given for and lapses when either changes. The step's status and notes are not changed. To accrue a bill instead, set the charge's yearsOfRelevance with updateCharge and regenerate its ledger "
    setAnnualAuditCutoffReview(input: SetAnnualAuditCutoffReviewInput!): AnnualAuditStepStatusInfo!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Saves the manual status and notes of the opening balance step (step 03) of a business's annual audit, creating the row when needed. The same as setAnnualAuditStepStatus with stepId 3 "
    setAnnualAuditStep03Status(input: SetAnnualAuditStep03StatusInput!): AnnualAuditStepStatusInfo!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Signs off a dynamic report template as the final Balance Sheet and/or Profit and Loss of an audit year (step 09) and locks it against editing. The step becomes COMPLETED once both reports have a template, IN_PROGRESS with one. A template this year pointed at before and no longer does is unlocked and removed from the step 09 sign-off of any year that used it, and the step's notes are cleared. Fails when the template does not exist or is locked as another year's final template. The writes are not one transaction "
    setAnnualAuditStep09Status(input: SetAnnualAuditStep09StatusInput!): AnnualAuditStepStatusInfo!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
    " Saves the manual status and notes of any step of a business's annual audit, creating the row when needed. The stored notes are overwritten on every call, with null when notes is omitted; the step's evidence is kept. Do not use it for step 9: setAnnualAuditStep09Status also locks the templates "
    setAnnualAuditStepStatus(input: SetAnnualAuditStepStatusInput!): AnnualAuditStepStatusInfo!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Chooses, or clears, the working dynamic report template of an audit year (step 05): the draft the Balance Sheet and/or Profit and Loss are prepared in. Stored in the evidence of the step 05 row, which is created as PENDING when missing; the step's status and notes are not changed and nothing is locked. Fails when the named template does not exist "
    setAnnualAuditWorkingTemplate(
      input: SetAnnualAuditWorkingTemplateInput!
    ): AnnualAuditStepStatusInfo!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
  }

  " Report slot an annual audit dynamic report template serves "
  enum AnnualAuditReportType {
    " the balance sheet (מאזן) "
    BALANCE_SHEET
    " the profit and loss statement (דוח רווח והפסד) "
    PROFIT_AND_LOSS
  }

  " User type classification for annual audit opening balance step "
  enum AnnualAuditOpeningBalanceUserType {
    " the audited year is the business's first year in Accounter and the year it was established: there is no opening balance to bring in "
    NEW
    " the audited year is the business's first year in Accounter, but it was established earlier: the opening balance must be entered as a balance charge "
    MIGRATING
    " the audited year is after the business's first year in Accounter: the previous year's books are already here "
    CONTINUING
    " the audited year is before the business's first year in Accounter "
    ERROR
  }

  " Status values for annual audit steps "
  enum AnnualAuditStepStatus {
    " done; completedAt holds when "
    COMPLETED
    " started and not finished "
    IN_PROGRESS
    " not started "
    PENDING
    " cannot be worked on until something else is fixed "
    BLOCKED
  }

  " Result type for annualAuditOpeningBalanceStatus query "
  type AnnualAuditOpeningBalanceStatusInfo {
    " the owner ID and the year "
    id: ID!
    " how the business relates to the audited year. Not resolvable when the admin context lacks the first Accounter year or the date established: the query then fails "
    userType: AnnualAuditOpeningBalanceUserType!
    " Only relevant for MIGRATING users: a financial charge with balance in its description whose ledger records span 31 December of the year before the audited one; null when none is found "
    balanceChargeId: UUID
    " the status the data implies: NEW is COMPLETED, CONTINUING is PENDING, MIGRATING is IN_PROGRESS once a balance charge exists and PENDING before, ERROR is BLOCKED. Never COMPLETED for a business with an opening balance: the accountant confirms that with setAnnualAuditStep03Status "
    derivedStatus: AnnualAuditStepStatus!
    " why the step is blocked, for userType ERROR; null otherwise "
    errorMessage: String
  }

  " The group of company and year facts a setup check is about "
  enum AnnualAuditSetupArea {
    " who the company is: name, file number, address (the business), assessing office and incorporation date (the admin business) "
    IDENTITY
    " the CPA representing the company before the Tax Authority (the admin business) "
    REPRESENTATIVE
    " the withholding tax file number and the year's tax advances and withholding tax IDs "
    YEARLY_IDS
    " the year's form 1214 profile "
    PROFILE_1214
    " the corporate tax rate of the year and the tax incentive regimes in force "
    REGIMES
    " the year's shareholders and their rights "
    SHAREHOLDERS
    " what form 973 needs for the year (only checked when the regimes require the form) "
    FORM_973
    " whether form 901a is required for the year "
    FORM_901A
  }

  " How much a setup check holds the annual audit back "
  enum AnnualAuditSetupSeverity {
    " a required fact is missing or invalid: the step is not done until it is fixed "
    ERROR
    " should be fixed, but does not hold the step back "
    WARNING
    " for information only "
    INFO
  }

  " The screen a setup check's fact is edited on "
  enum AnnualAuditSetupTarget {
    " the business page, contact tab: name, file number, address, phone "
    BUSINESS_CONTACT
    " the business page, admin tab: assessing office, incorporation date, tax representative, yearly tax IDs "
    BUSINESS_ADMIN
    " the business page, admin tab, tax incentives: the regimes and the benefited intangible assets "
    TAX_INCENTIVES
    " the form 1214 report as a whole, for an issue of a section the setup step does not know "
    REPORT_1214
    " the form 1214 report, company details section "
    REPORT_1214_COMPANY
    " the form 1214 report, declarations section "
    REPORT_1214_DECLARATIONS
    " the form 1214 report, other details section "
    REPORT_1214_OTHER_DETAILS
    " the form 1214 report, shareholders section "
    REPORT_1214_SHAREHOLDERS
    " the form 1214 report, related companies section "
    REPORT_1214_RELATED_COMPANIES
    " the form 1214 report, R&D investments section "
    REPORT_1214_RD_INVESTMENTS
    " the form 973 report and its profile "
    REPORT_973
    " the form 901a report "
    REPORT_901A
    " the workers list (each worker's R&D employee flag) "
    WORKERS
    " no screen edits this fact yet "
    NONE
  }

  " One missing, invalid or inconsistent company or year fact of the annual audit setup step "
  type AnnualAuditSetupCheck {
    " the owner ID, the year and the check ID, joined with colons "
    id: ID!
    " stable identifier of the check, such as identity.address.drift or shareholders.dividendRights.total "
    checkId: String!
    area: AnnualAuditSetupArea!
    severity: AnnualAuditSetupSeverity!
    " English message for the user "
    message: String!
    " the screen the fact is edited on "
    target: AnnualAuditSetupTarget!
    " the individual findings the check sums up, such as the issues of a form 1214 section; often empty "
    details: [String!]!
  }

  " The result of the company and year setup step (step 0) of the annual audit "
  type AnnualAuditSetupChecks {
    " the owner ID and the year "
    id: ID!
    ownerId: UUID!
    " the audited tax year "
    year: Int!
    " COMPLETED when no check is an ERROR, PENDING otherwise; warnings never hold the step back "
    status: AnnualAuditStepStatus!
    " the checks, errors first, then warnings, then information "
    items: [AnnualAuditSetupCheck!]!
  }

  " One of the four balance-sheet accounts that carry the cut-off, as named in the admin context "
  enum AnnualAuditAccrualAccount {
    " accrued expenses (הוצאות לשלם): a liability for services received in the year and billed later "
    EXPENSES_TO_PAY
    " prepaid expenses (הוצאות מראש): an asset for services paid in the year and received later "
    EXPENSES_IN_ADVANCE
    " accrued income (הכנסות לקבל): an asset for services given in the year and billed later "
    INCOME_TO_COLLECT
    " deferred income (הכנסות מראש): a liability for services billed in the year and given later "
    INCOME_IN_ADVANCE
  }

  " Whether a bill after year end is an expense of the business or an income "
  enum AnnualAuditCutoffBillDirection {
    " the business is the debtor of the document "
    EXPENSE
    " the business is the creditor of the document "
    INCOME
  }

  " The cut-off and accruals step (step 3a) of the annual audit "
  type AnnualAuditCutoff {
    " the owner ID and the year "
    id: ID!
    ownerId: UUID!
    " the audited tax year "
    year: Int!
    " how many months after year end were searched for bills "
    monthsAfterYearEnd: Int!
    " the last date searched for bills "
    windowEnd: TimelessDate!
    " COMPLETED when every bill is accrued or dismissed and every flagged swing acknowledged; IN_PROGRESS when some are; PENDING when none is; BLOCKED when an accrual account is not set in the admin context "
    status: AnnualAuditStepStatus!
    " the four accrual accounts, in the order expenses to pay, expenses in advance, income to collect, income in advance "
    accounts: [AnnualAuditAccrualAccountBalance!]!
    " the bills dated after year end inside the window, oldest first: one per charge "
    bills: [AnnualAuditCutoffBill!]!
  }

  " One accrual account at the end of the audited year and the year before. Balances are in the local currency with the account's normal side positive: credit for expenses to pay and income in advance, debit for expenses in advance and income to collect "
  type AnnualAuditAccrualAccountBalance {
    " the owner ID, the year and the account, joined with colons "
    id: ID!
    account: AnnualAuditAccrualAccount!
    " the tax category the admin context names for the account; null when it is not set "
    taxCategory: TaxCategory
    " the balance on 31 December of the audited year "
    closingBalance: FinancialAmount!
    " the balance on 31 December of the year before "
    priorBalance: FinancialAmount!
    " closingBalance minus priorBalance "
    change: FinancialAmount!
    " the change as a share of priorBalance, 0.5 meaning 50%; null when priorBalance is zero "
    changeRatio: Float
    " true when the change is a large swing by the query's rule "
    flagged: Boolean!
    " the saved acknowledgement of the swing, when it still matches both balances "
    acknowledgement: AnnualAuditCutoffSwingAcknowledgement
    " the charges behind the balances, largest closing amount first; charges with nothing at either date are left out "
    charges: [AnnualAuditAccrualChargeBalance!]!
  }

  " What one charge contributes to an accrual account's balances "
  type AnnualAuditAccrualChargeBalance {
    " the owner ID, the year, the account and the charge ID, joined with colons "
    id: ID!
    chargeId: UUID!
    charge: Charge
    " its share of the balance on 31 December of the audited year "
    closingAmount: FinancialAmount!
    " its share of the balance on 31 December of the year before "
    priorAmount: FinancialAmount!
  }

  " A swing of an accrual account acknowledged with a note " # eslint-disable-next-line @graphql-eslint/strict-id-in-types -- a value of its account, which carries the id
  type AnnualAuditCutoffSwingAcknowledgement {
    note: String!
    " when it was saved "
    acknowledgedAt: DateTime
  }

  " A bill dated after year end, which may belong to the audited year: the charge and the document that dates it (its earliest invoice, or its earliest receipt when it has none) "
  type AnnualAuditCutoffBill {
    " the owner ID, the year and the charge ID, joined with colons "
    id: ID!
    chargeId: UUID!
    charge: Charge
    documentType: DocumentType!
    documentDate: TimelessDate!
    direction: AnnualAuditCutoffBillDirection!
    " the other side of the document; null when it is not set "
    counterparty: FinancialEntity
    " the document total, VAT included, in the document currency "
    totalAmount: FinancialAmount!
    " the total less VAT, in the document currency: the share the ledger spreads across years "
    netAmount: FinancialAmount!
    description: String
    remarks: String
    " a service or billing period the description or remarks state, as written; null when they state none "
    servicePeriodHint: String
    " the charge's years of relevance as stored "
    spreadYears: [TimelessDate!]!
    " true when the charge's spread already books a share in the audited year "
    accrued: Boolean!
    " the note the bill was dismissed with; null when it was not dismissed "
    dismissal: AnnualAuditCutoffDismissal
  }

  " A bill after year end dismissed as not belonging to the audited year " # eslint-disable-next-line @graphql-eslint/strict-id-in-types -- a value of its bill, which carries the id
  type AnnualAuditCutoffDismissal {
    note: String!
    " when it was saved "
    dismissedAt: DateTime
  }

  " What a cut-off review decision is about "
  enum AnnualAuditCutoffReviewKind {
    " a bill after year end, keyed by its charge ID "
    BILL
    " a swing of an accrual account, keyed by the AnnualAuditAccrualAccount value "
    SWING
  }

  " Input for setAnnualAuditCutoffReview "
  input SetAnnualAuditCutoffReviewInput {
    " the business; it must be the request's active business for the write to go through "
    ownerId: UUID!
    " the audited tax year "
    year: Int!
    kind: AnnualAuditCutoffReviewKind!
    " the charge ID for a BILL, the account (such as EXPENSES_TO_PAY) for a SWING "
    key: String!
    " the reason; required unless clear is true "
    note: String
    " true removes the saved decision "
    clear: Boolean
  }

  " Persisted manual status for a single annual audit step "
  type AnnualAuditStepStatusInfo {
    " the owner ID, the year and the step ID, joined with colons "
    id: ID!
    ownerId: UUID!
    " the audited tax year "
    year: Int!
    " the step's number as text without a leading zero, such as 3, 5 or 9 "
    stepId: String!
    status: AnnualAuditStepStatus!
    " free-text notes saved with the status "
    notes: String
    " JSON-encoded evidence metadata (step-specific structure). For steps 5 and 9 an object with balanceSheetTemplateName and profitAndLossTemplateName, the dynamic report templates of each report; older step 9 rows may hold lockedTemplateName, one template for both. For step 3a an object with bills (dismissals by charge ID) and swings (acknowledgements by accrual account), written by setAnnualAuditCutoffReview "
    evidence: String
    " when the row was last changed "
    updatedAt: DateTime!
    " when the step first became COMPLETED; null while it is in any other status "
    completedAt: DateTime
  }

  " Input for setting Step 03 (opening balance) manual status "
  input SetAnnualAuditStep03StatusInput {
    " the business; it must be the request's active business for the write to go through "
    ownerId: UUID!
    " the audited tax year "
    year: Int!
    " the status to save "
    status: AnnualAuditStepStatus!
    " notes to save with the status; omitted or null erases the stored notes "
    notes: String
  }

  " Input for setting Step 09 (save final dynamic report template) status "
  input SetAnnualAuditStep09StatusInput {
    " the business that owns the template; it must be the request's active business for the write to go through "
    ownerId: UUID!
    " the audited tax year "
    year: Int!
    " The name of the dynamic report template to lock as the final draft "
    templateName: String!
    " The report the template is locked for. Omitted = both Balance Sheet and Profit and Loss "
    reportType: AnnualAuditReportType
  }

  " Input for setting the working dynamic report template(s) of an annual audit (step 05) "
  input SetAnnualAuditWorkingTemplateInput {
    " the business that owns the template; it must be the request's active business for the write to go through "
    ownerId: UUID!
    " the audited tax year "
    year: Int!
    " The working template name. null clears the working template "
    templateName: String
    " The report the template is used for. Omitted = both Balance Sheet and Profit and Loss "
    reportType: AnnualAuditReportType
  }

  " Generic input for manually setting any annual audit step status "
  input SetAnnualAuditStepStatusInput {
    " the business; it must be the request's active business for the write to go through "
    ownerId: UUID!
    " the audited tax year "
    year: Int!
    " the step's number as text without a leading zero, such as 3 or 13. Not validated: an unknown value is stored as its own row "
    stepId: String!
    " the status to save "
    status: AnnualAuditStepStatus!
    " notes to save with the status; omitted or null erases the stored notes "
    notes: String
  }
`;
