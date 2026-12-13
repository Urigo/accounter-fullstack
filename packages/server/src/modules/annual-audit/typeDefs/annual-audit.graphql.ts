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
  }

  extend type Mutation {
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
`;
