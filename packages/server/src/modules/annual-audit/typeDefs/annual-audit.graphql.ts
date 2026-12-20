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
  }

  extend type Query {
    " The corporate tax payable roll-forward of a tax year, for the tax report step (step 13) of the annual audit: the balance of the tax payable accounts (every account on the tax authority's sort code, or the admin context's taxPayableAccounts when set) at the end of the year before, each movement of the year in its line (prior-year balance paid, advances, withholding credited, the year's tax as booked, other), and the balance at the end of the year, with the checks the step needs. Movements are classified from what the data says: the year's tax-expense charge, the counter-account, the charge's years of relevance, description and tags. Derived on each call; only the notes on movements are saved. Must be the request's active business: the tax computation reads its admin context "
    annualAuditTaxPayableRollForward(
      " the business; must be the request's active business "
      ownerId: UUID!
      " the audited tax year, from 2000 up to the current year "
      year: Int!
    ): AnnualAuditTaxPayableRollForward!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Saves, or with an empty note removes, the accountant's note explaining one movement of the tax payable roll-forward (step 13), keyed by the charge that made it. The step's status and notes are not changed. A note is what clears an unclassified movement or an expense against the tax payable that is not added back "
    setAnnualAuditTaxPayableNote(
      input: SetAnnualAuditTaxPayableNoteInput!
    ): AnnualAuditStepStatusInfo!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Sets, or with an empty period removes, the month an advance payment of the tax payable roll-forward (step 13) pays for. Used to confirm the December proposed for a January payment that names no month, or to set it to January. Stored with the step 13 evidence of the year the payment was made in; the step's status and notes are not changed "
    setAnnualAuditTaxPayableAdvancePeriod(
      input: SetAnnualAuditTaxPayableAdvancePeriodInput!
    ): AnnualAuditStepStatusInfo!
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
    " JSON-encoded evidence metadata (step-specific structure). For steps 5 and 9 an object with balanceSheetTemplateName and profitAndLossTemplateName, the dynamic report templates of each report; older step 9 rows may hold lockedTemplateName, one template for both "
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

  " a note on one tax payable movement "
  input SetAnnualAuditTaxPayableNoteInput {
    " the business; must be the request's active business "
    ownerId: UUID!
    " the audited tax year "
    year: Int!
    " the charge whose movement the note explains "
    chargeId: UUID!
    " the explanation; empty or null removes the note "
    note: String
  }

  " the month an advance payment pays for "
  input SetAnnualAuditTaxPayableAdvancePeriodInput {
    " the business; must be the request's active business "
    ownerId: UUID!
    " the year the payment was made in (the year of its date) "
    paymentYear: Int!
    " the charge of the payment "
    chargeId: UUID!
    " the month it pays for, as YYYY-MM; empty or null removes it "
    period: String
  }

  " the line of the tax payable roll-forward a movement is counted in "
  enum AnnualAuditTaxPayableLineKind {
    " payments in the year of an earlier year's balance, with its linkage and interest: charges tied to an earlier year by their years of relevance, description or tags "
    PRIOR_YEAR_BALANCE
    " advances (מקדמות) paid in the year: payments named as an advance or naming the month they pay (MM/YYYY), and payments not tied to an earlier year. Includes the January payment of the previous December's advance; advancesForYear has the advances for the year's own months "
    ADVANCES
    " tax withheld at source credited against the tax: movements against a withholding tax account, or whose description or tags name withholding "
    WITHHOLDING
    " tax withheld abroad (foreign dividends and bonds), booked to a foreign withholding account on the tax payable line, or credited against it: a foreign tax credit, not an Israeli advance "
    FOREIGN_WITHHOLDING
    " the year's tax as booked by its tax-expense charge (step 4) "
    TAX_FOR_YEAR
    " anything else; each needs a note "
    OTHER
  }

  " what a tax payable balance means "
  enum AnnualAuditTaxPayableBalanceMeaning {
    " a credit balance: still payable to the tax authority "
    PAYABLE
    " a debit balance: due back from the tax authority "
    REFUNDABLE
    " nil "
    SETTLED
  }

  " a check of the tax payable roll-forward "
  enum AnnualAuditTaxPayableCheckKind {
    " the tax for the year as booked equals the tax computed in the tax report "
    TAX_FOR_YEAR_MATCHES
    " every other movement is explained with a note "
    OTHER_MOVEMENTS_EXPLAINED
    " linkage, interest and fines paid on tax and booked against the tax payable are on accounts the tax computation adds back (the fines tax category, or a tax-excluded account on sort code 990), or explained with a note "
    NON_DEDUCTIBLE_ADDED_BACK
    " linkage and interest received on a tax refund and booked against the tax authority side of the tax payable (not a withholding account) are on an account the tax computation leaves out of taxable income (a tax-excluded account on sort code 990), or explained with a note "
    REFUND_LINKAGE_EXCLUDED
    " no foreign tax withheld is open at the end of the year, or each foreign withholding movement is explained with a note: the tax computation gives no foreign tax credit yet "
    FOREIGN_TAX_CREDIT
    " every advance has the month it pays: a January payment that names no month is proposed as the December before, and the user confirms it or sets it to January "
    ADVANCE_PERIODS_CONFIRMED
    " the closing balance equals the ledger balance of the tax authority's sort code (the balance-sheet line), no account of that line with a balance is missing from the tax payable accounts, and none of them is outside it "
    CLOSING_BALANCE_MATCHES_LEDGER
  }

  " where the tax payable accounts come from "
  enum AnnualAuditTaxPayableAccountsSource {
    " every account on the tax authority's sort code, other authorities left out (the default) "
    SORT_CODE
    " the admin context's taxPayableAccounts list "
    ADMIN_CONTEXT
  }

  " the corporate tax payable roll-forward of a tax year. Amounts are in local currency and signed as their effect on the payable: positive raises it (tax booked, a refund received), negative lowers it (a payment, withholding credited) "
  type AnnualAuditTaxPayableRollForward {
    " the owner ID and the year "
    id: ID!
    year: Int!
    " the tax payable accounts netted "
    accounts: [FinancialEntity!]!
    accountsSource: AnnualAuditTaxPayableAccountsSource!
    " the tax authority's sort code: the balance-sheet line the closing balance is checked against; null when the tax authority has none "
    sortCode: Int
    " accounts on that sort code with a balance at the end of the year that are not tax payable accounts; empty when the check passes "
    missingAccounts: [FinancialEntity!]!
    " tax payable accounts that are not on that sort code "
    outsideLineAccounts: [FinancialEntity!]!
    " the balance of the accounts at the end of the year before; positive is payable "
    openingBalance: FinancialAmount!
    " the movements of the year, one line per kind, always all five in a fixed order "
    lines: [AnnualAuditTaxPayableLine!]!
    " the opening balance plus every line "
    closingBalance: FinancialAmount!
    " the ledger balance of the balance-sheet line (every account on the tax authority's sort code, other authorities left out) at the end of the year, read on its own "
    ledgerClosingBalance: FinancialAmount!
    " the advances paid for the year's own months, as form 1214 reports them: February to December paid in the year, and December paid in January or February of the year after "
    advancesForYear: AnnualAuditTaxPayableAdvancesForYear!
    closingBalanceMeaning: AnnualAuditTaxPayableBalanceMeaning!
    " the current tax computed for the year in the tax report; null when it could not be computed (see computedTaxError) "
    computedTax: FinancialAmount
    " why the tax could not be computed "
    computedTaxError: String
    " the tax for the year as booked less the tax computed; null without a computed tax "
    taxForYearDifference: FinancialAmount
    checks: [AnnualAuditTaxPayableCheck!]!
    " every check passed: the step is done without an override "
    checksPassed: Boolean!
  }

  " a line of the tax payable roll-forward "
  type AnnualAuditTaxPayableLine {
    " the owner, the year and the kind "
    id: ID!
    kind: AnnualAuditTaxPayableLineKind!
    " the sum of its movements "
    amount: FinancialAmount!
    movements: [AnnualAuditTaxPayableMovement!]!
  }

  " what one charge moved the tax payable accounts by in the year "
  type AnnualAuditTaxPayableMovement {
    " the owner, the year and the charge "
    id: ID!
    charge: Charge!
    amount: FinancialAmount!
    " the latest invoice date of the charge's records in the year "
    date: TimelessDate!
    description: String
    " the tax year the data ties the charge to, when it does "
    relatedYear: Int
    " why it is counted in its line "
    reason: String!
    " for an advance, the month it pays for, as YYYY-MM: named in its description as MM/YYYY, or set with setAnnualAuditTaxPayableAdvancePeriod, or else deduced from the payment date (a payment up to the 23rd of a month pays the month before; a January payment is proposed as the December before, to confirm) "
    advancePeriod: String
    " true when advancePeriod was deduced from the payment date "
    advancePeriodDeduced: Boolean!
    " true for a January payment that names no month: advancePeriod is the proposed December before, to confirm with setAnnualAuditTaxPayableAdvancePeriod "
    advancePeriodNeedsConfirmation: Boolean!
    " linkage, interest and fines booked to the profit and loss against the tax payable in this charge: paid (an expense) or received on a refund (income) "
    expenseAccounts: [AnnualAuditTaxPayableExpenseAccount!]!
    " the accountant's note, when saved "
    note: String
  }

  " an expense booked against the tax payable "
  type AnnualAuditTaxPayableExpenseAccount {
    " the owner, the year, the charge and the account "
    id: ID!
    account: FinancialEntity!
    " positive for an expense, negative for income "
    amount: FinancialAmount!
    " whether the tax computation treats it as it must: an expense is added back (the fines tax category, or a tax-excluded account on sort code 990), income is left out of taxable income (a tax-excluded account on sort code 990) "
    addedBack: Boolean!
  }

  " the advances paid for the months of a tax year "
  type AnnualAuditTaxPayableAdvancesForYear {
    " the owner and the year "
    id: ID!
    " what was paid, positive "
    amount: FinancialAmount!
    " the payments, each with the month it pays for "
    movements: [AnnualAuditTaxPayableMovement!]!
  }

  " a check of the tax payable roll-forward, and what it found "
  type AnnualAuditTaxPayableCheck {
    " the owner, the year and the kind "
    id: ID!
    kind: AnnualAuditTaxPayableCheckKind!
    passed: Boolean!
    message: String!
  }
`;
