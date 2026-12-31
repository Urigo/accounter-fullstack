import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Calculate a month's payroll (YYYY-MM) for every Israeli employee employed in it, from the year-to-date state before the month and the month inputs. Nothing is stored "
    payrollPreview(month: String!): PayrollPreview!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " The stored payroll run of a month (YYYY-MM); null when none was created "
    payrollRun(month: String!): PayrollRun
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Stored payroll runs, newest month first; only of one year when year is given "
    payrollRuns(year: Int): [PayrollRun!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Files generated for a month's payroll run (uniform pension file, Bituach Leumi report, MASAV), newest first; empty when there is no run "
    payrollRunFiles(month: String!): [PayrollRunFile!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Re-check stored payroll history of a range of months (YYYY-MM, both included) against the rules: minimum wage, mandatory pension, credit points, Bituach Leumi bands, cumulative tax, finalized payslips that were calculated without an earlier month of the tax year (and which later payslip makes up for it), and more "
    payrollAudit(fromMonth: String!, toMonth: String!): PayrollAudit!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " The salary charges that pay a month (YYYY-MM): the charges its salary records are on, or, while it has none, the salary charges whose payments date them to it (paid in the month after) "
    payrollMonthSalaryCharges(month: String!): [Charge!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " A payroll form as a PDF. FORM_101, FORM_106 and PAYSLIP are per worker (workerId required; month required for PAYSLIP); FORM_102 is per month and FORM_126 per year. FORM_101 is a pre-filled draft from the worker's tax profile of the year, or of the latest earlier year when that one has none, and the form then says which. FORM_106 covers the months of the year with a finalized payslip or a salary record: its warnings name the months it leaves out, and a year with no recorded pay is refused. An employee may download their own FORM_101, FORM_106 and payslips "
    payrollForm(
      workerId: UUID
      form: PayrollFormKind!
      year: Int!
      " 1 to 12; required for PAYSLIP and FORM_102 "
      month: Int
    ): PayrollFormFile!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant", "employee"])
    " The Form 126 file of a tax year, as the Tax Authority and Bituach Leumi take it (fixed width, Hebrew in code page 862), from the year's finalized payslips and, for months that were not paid through a payroll run, their salary records. Its warnings name the fields to check. The summary PDF is payrollForm with FORM_126 "
    payrollForm126File(
      year: Int!
      report: PayrollForm126Report! = ANNUAL
      " true for a file that replaces a report of the same kind that was already sent to Bituach Leumi "
      correction: Boolean! = false
    ): PayrollFormFile! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " The employer's payroll registrations: deduction file, Bituach Leumi file, MASAV codes, the contact and bank account of the pension file. Null until set "
    payrollEmployerSettings: PayrollEmployerSettings
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Enter or replace a worker's inputs for a month: days, one-off pay items, benefit values, other-employer salary and reserve-duty pay. Stored as approved "
    setPayrollMonthInputs(
      workerId: UUID!
      " YYYY-MM "
      month: String!
      input: PayrollMonthInputsInput!
    ): PayrollMonthInputs! @requiresAuth @requiresRole(role: "business_owner")
    " Approve the submitted month inputs of a month (YYYY-MM): of the given workers, or of every worker when workerIds is omitted "
    approveMonthInputs(month: String!, workerIds: [UUID!]): [PayrollMonthInputs!]!
      @requiresAuth
      @requiresRole(role: "business_owner")
    " Calculate a month's payroll (YYYY-MM) and store it as a draft run. A run of the month that is not finalized is recalculated and goes back to DRAFT; its comments are kept "
    createPayrollRun(month: String!): PayrollRun!
      @requiresAuth
      @requiresRole(role: "business_owner")
    " Send a draft run to review by the accountant "
    submitPayrollRunForReview(month: String!): PayrollRun!
      @requiresAuth
      @requiresRole(role: "business_owner")
    " Comment on a month's payroll run, optionally about one worker "
    commentOnPayrollRun(month: String!, text: String!, workerId: UUID): PayrollRun!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Approve a month's payroll run (from DRAFT or IN_REVIEW) "
    approvePayrollRun(month: String!): PayrollRun!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Finalize an approved run: store it as history and write its numbers as the salary records of the given salary charge, in one transaction. Fails when a worker of the run already has a salary record for the month "
    finalizePayrollRun(month: String!, chargeId: UUID!): PayrollRun!
      @requiresAuth
      @requiresRole(role: "business_owner")
    " Produce the files of an approved or finalized run (YYYY-MM): a uniform pension file per fund, the Bituach Leumi monthly report, the Form 102 PDF and the MASAV salary transfer. Replaces the run's earlier generated files; a file whose data is missing is skipped with the reason. Finalizing produces them too, and calculating the run again removes them "
    generatePayrollRunFiles(
      month: String!
      " the salary payment date of the MASAV file; defaults to the 9th of the next month "
      paymentDate: TimelessDate
      " the day the pension and training funds were paid, for their uniform files; defaults to the payment of the fund on the run's salary charge, or to the 15th of the next month "
      fundsPaymentDate: TimelessDate
      " the bank's reference (Hebrew: אסמכתא) of that payment; defaults to the one on the run's salary charge, or to one made of the employer, the fund and the date "
      fundsPaymentReference: String
    ): PayrollRunFilesResult! @requiresAuth @requiresRole(role: "business_owner")
    " Set the employer's payroll registrations "
    updatePayrollEmployerSettings(input: PayrollEmployerSettingsInput!): PayrollEmployerSettings!
      @requiresAuth
      @requiresRole(role: "business_owner")
  }

  " the reports of a tax year that a Form 126 file is sent as "
  enum PayrollForm126Report {
    " the final report of the year: the same file goes to the Tax Authority and to Bituach Leumi, by April 30 of the next year "
    ANNUAL
    " the first report of the whole year to Bituach Leumi, by January 18 of the next year "
    BITUACH_LEUMI_YEAR
    " January to June, to Bituach Leumi, by July 18 of the same year "
    BITUACH_LEUMI_HALF_YEAR
  }

  " the employer's payroll registrations "
  type PayrollEmployerSettings {
    id: ID!
    " income-tax deduction file (Hebrew: תיק ניכויים), 9 digits starting with 9 "
    deductionFileNumber: String
    " Bituach Leumi employer file, when it differs from the deduction file "
    nationalInsuranceFileNumber: String
    " MASAV institution code, 8 digits "
    masavInstitutionCode: String
    " MASAV sender code, 5 digits "
    masavSenderCode: String
    contactFirstName: String
    contactLastName: String
    contactPhone: String
    contactMobile: String
    contactEmail: String
    " the account the pension deposits are paid from "
    bankNumber: Int
    branchNumber: Int
    accountNumber: String
  }

  " the employer's payroll registrations; a field left out is cleared "
  input PayrollEmployerSettingsInput {
    deductionFileNumber: String
    nationalInsuranceFileNumber: String
    masavInstitutionCode: String
    masavSenderCode: String
    contactFirstName: String
    contactLastName: String
    contactPhone: String
    contactMobile: String
    contactEmail: String
    bankNumber: Int
    branchNumber: Int
    accountNumber: String
  }

  " result of generatePayrollRunFiles "
  type PayrollRunFilesResult {
    files: [PayrollRunFile!]!
    skipped: [PayrollRunFileSkipped!]!
  }

  " a run file that was not produced, and why "
  type PayrollRunFileSkipped {
    kind: PayrollRunFileKind!
    fundId: UUID
    reason: String!
  }

  " status of a worker's month inputs "
  enum PayrollMonthInputsStatus {
    " entered, not submitted "
    DRAFT
    " submitted by the employee, waiting for the owner "
    SUBMITTED
    APPROVED
  }

  " status of a payroll run "
  enum PayrollRunStatus {
    DRAFT
    IN_REVIEW
    APPROVED
    FINALIZED
  }

  " a payroll form "
  enum PayrollFormKind {
    " employee tax card, as a pre-filled draft: the employee copies it to the Tax Authority's official form and signs that one "
    FORM_101
    " annual statement of an employee's pay and deductions "
    FORM_106
    " monthly report of withholdings to Bituach Leumi and the Tax Authority "
    FORM_102
    " employer annual report "
    FORM_126
    PAYSLIP
  }

  " kind of a file generated for a payroll run "
  enum PayrollRunFileKind {
    " uniform pension deposit file (Hebrew: ממשק אחיד), one per fund "
    PENSION_UNIFORM_FILE
    " Bituach Leumi online report with the per-employee file "
    BITUACH_LEUMI_REPORT
    " MASAV salary transfer file "
    MASAV
    FORM_102
    OTHER
  }

  " severity of an audit finding "
  enum PayrollAuditSeverity {
    ERROR
    WARNING
    INFO
  }

  " a worker's inputs for one month "
  type PayrollMonthInputs {
    id: UUID!
    workerId: UUID!
    worker: Worker!
    " YYYY-MM "
    month: String!
    status: PayrollMonthInputsStatus!
    workDays: Float
    workHours: Float
    vacationDays: Float!
    sickDays: Float!
    " reserve duty (Hebrew: מילואים) days "
    reserveDays: Float!
    " one-off pay of the month: bonus, differences, gifts "
    payItems: [PayComponent!]!
    " benefit values of the month, on top of the recurring ones in the terms "
    benefitValues: [BenefitInKind!]!
    " salary from another employer, for tax coordination "
    otherEmployerSalary: Float
    otherEmployerTax: Float
    " reserve-duty pay received from Bituach Leumi "
    reserveDutyPay: Float
    " the employee's note when submitting "
    employeeNote: String
    ownerNote: String
    submittedAt: DateTime
    approvedAt: DateTime
  }

  " inputs of a worker for a month "
  input PayrollMonthInputsInput {
    workDays: Float
    workHours: Float
    vacationDays: Float
    sickDays: Float
    reserveDays: Float
    payItems: [PayComponentInput!]
    benefitValues: [BenefitInKindInput!]
    otherEmployerSalary: Float
    otherEmployerTax: Float
    reserveDutyPay: Float
    ownerNote: String
  }

  " a payslip: one worker's calculated pay for one month "
  type Payslip {
    " the stored payslip id, or preview:<workerId>:<month> for a preview "
    id: ID!
    workerId: UUID!
    worker: Worker!
    " YYYY-MM "
    month: String!
    " the run it belongs to; null for a preview "
    runId: UUID
    gross: Float!
    taxableIncome: Float!
    " income Bituach Leumi contributions are calculated on "
    insurableIncome: Float!
    " gross less income tax, Bituach Leumi, health and the employee's pension and training fund: what the salary records hold "
    net: Float!
    " what is transferred to the worker: net less voluntary deductions plus reimbursements "
    netToPay: Float!
    reimbursements: Float!
    voluntaryDeductions: Float!
    employerCost: Float!
    earnings: [PayslipLine!]!
    " benefits in kind and taxed deposit excesses: taxed, not paid "
    benefits: [PayslipLine!]!
    deductions: [PayslipLine!]!
    employerContributions: [PayslipLine!]!
    incomeTax: Float!
    nationalInsuranceEmployee: Float!
    healthInsurance: Float!
    nationalInsuranceEmployer: Float!
    pensionEmployee: Float!
    pensionEmployer: Float!
    severance: Float!
    trainingFundEmployee: Float!
    trainingFundEmployer: Float!
    " taxable value of benefits in kind (Hebrew: זקיפות) "
    imputedIncome: Float!
    creditPoints: Float!
    pensionFundId: UUID
    trainingFundId: UUID
    vacationBalance: Float
    sickBalance: Float
    " calculator warnings about this payslip "
    warnings: [String!]!
    " year-to-date figures after this month "
    ytd: PayslipYtd!
  }

  " one line of a payslip "
  type PayslipLine {
    code: String!
    label: String!
    amount: Float!
    quantity: Float
    rate: Float
  }

  " year-to-date figures "
  type PayslipYtd {
    taxYear: Int!
    months: Int!
    gross: Float!
    taxableIncome: Float!
    incomeTax: Float!
    nationalInsuranceEmployee: Float!
    healthInsurance: Float!
    pensionEmployee: Float!
    trainingFundEmployee: Float!
    imputedIncome: Float!
  }

  " totals of a month's payroll "
  type PayrollTotals {
    workerCount: Int!
    gross: Float!
    net: Float!
    " what is transferred to the workers "
    netToPay: Float!
    employerCost: Float!
    incomeTax: Float!
    nationalInsuranceEmployee: Float!
    nationalInsuranceEmployer: Float!
    healthInsurance: Float!
    pensionEmployee: Float!
    pensionEmployer: Float!
    severance: Float!
    trainingFundEmployee: Float!
    trainingFundEmployer: Float!
    form102: Form102Totals
  }

  " the figures of the monthly Form 102 "
  type Form102Totals {
    employeeCount: Int!
    controllingShareholderCount: Int!
    nationalInsuranceBase: Float!
    nationalInsuranceEmployee: Float!
    nationalInsuranceEmployer: Float!
    healthInsurance: Float!
    incomeTax: Float!
    " Bituach Leumi and health contributions, employee and employer, as the form computes them on each column's total wages "
    totalContributions: Float!
  }

  " a worker left out of a payroll calculation, and why "
  type PayrollSkippedWorker {
    worker: Worker!
    reason: String!
  }

  " an earlier month of the tax year, and the workers on a month's payroll it is listed for "
  type PayrollEarlierMonth {
    " YYYY-MM "
    month: String!
    workers: [Worker!]!
    " whether the workers are everyone on the payroll who was employed in the month "
    allWorkers: Boolean!
  }

  " a month's payroll, calculated but not stored "
  type PayrollPreview {
    id: ID!
    " YYYY-MM "
    month: String!
    rulesVersion: String!
    payslips: [Payslip!]!
    totals: PayrollTotals!
    skippedWorkers: [PayrollSkippedWorker!]!
    " earlier months of the tax year that a worker was employed in and has no payslip or salary record of, oldest first; empty when none is missing. The payslips' year-to-date amounts leave them out, so the cumulative income tax counts them as months without income. Generate the ledgers of the salary charges oldest month first, or enter the missing salary records (insertOrUpdateSalaryRecords) "
    missingMonths: [PayrollEarlierMonth!]!
    " earlier months of the tax year that these payslips make up for, oldest first; empty when there are none. They were stored only after a later month was finalized without them. Finalized payslips do not change, so what they left out comes in here: this month's income tax, credit points and taxable benefits can be higher or lower than a regular month's, and the tax year ends as if every month had been counted in time. Each payslip concerned says so in its warnings "
    lateMonths: [PayrollEarlierMonth!]!
    " always empty: a month that a finalized payslip was calculated without is in missingMonths until it is stored, and in lateMonths from then on "
    incompletePayslips: [PayrollEarlierMonth!]!
      @deprecated(reason: "Always empty: later payslips make up for the month. Use lateMonths")
    " workers whose inputs for the month are submitted but not approved yet. The payslips count them already, and each says so in its warnings "
    unapprovedInputs: [PayrollMonthInputs!]!
    " employees on the month's payroll who have not reported their days off yet: they neither submitted vacation, sick or reserve-duty days nor said that they had none (submitMyMonthInputs with zeros). Days that the owner entered are not the employee's report. Empty for a future month, and without employees whose month is paid or finalized "
    unreportedWorkers: [Worker!]!
    " changes per worker against the previous month's finalized run "
    previousMonthDiff: [PayrollWorkerDiff!]!
  }

  " a stored payroll run of one month "
  type PayrollRun {
    id: UUID!
    " YYYY-MM "
    month: String!
    status: PayrollRunStatus!
    rulesVersion: String
    totals: PayrollTotals!
    payslips: [Payslip!]!
    skippedWorkers: [PayrollSkippedWorker!]!
    comments: [PayrollRunComment!]!
    " changes per worker against the previous month's finalized run "
    previousMonthDiff: [PayrollWorkerDiff!]!
    " the salary charge the finalized run was written to "
    charge: SalaryCharge
    files: [PayrollRunFile!]!
    createdAt: DateTime!
    approvedAt: DateTime
    finalizedAt: DateTime
  }

  " a comment on a payroll run "
  type PayrollRunComment {
    id: ID!
    " the role of the author: business_owner or accountant "
    authorRole: String
    authorUserId: UUID
    " the worker the comment is about; null for the whole run "
    workerId: UUID
    text: String!
    createdAt: DateTime!
  }

  " a worker's change against the previous month "
  type PayrollWorkerDiff {
    workerId: UUID!
    worker: Worker!
    gross: Float!
    previousGross: Float
    net: Float!
    previousNet: Float
    employerCost: Float!
    previousEmployerCost: Float
  }

  " a file generated for a payroll run "
  type PayrollRunFile {
    id: UUID!
    kind: PayrollRunFileKind!
    fileName: String!
    mimeType: String!
    " the fund a uniform pension file is for "
    fundId: UUID
    " the document holding the file, when stored as a document "
    documentId: UUID
    " the file as base64, when stored inline "
    encodedContent: String
    createdAt: DateTime!
  }

  " a finding of the payroll audit "
  type PayrollAuditFinding {
    id: ID!
    workerId: UUID!
    worker: Worker!
    " YYYY-MM "
    month: String!
    code: String!
    severity: PayrollAuditSeverity!
    message: String!
    expected: Float
    actual: Float
    " the salary charge of the worker's salary record for the month; null when it has none "
    salaryCharge: Charge
  }

  " result of payrollAudit "
  type PayrollAudit {
    id: ID!
    fromMonth: String!
    toMonth: String!
    rulesVersion: String!
    " months (YYYY-MM) in which at least one payslip or salary record of the business's workers was audited "
    checkedMonths: [String!]!
    " months (YYYY-MM) of the range in which nothing was audited: no payslips or salary records of the business's workers, or none the audit could rebuild "
    uncheckedMonths: [String!]!
    findings: [PayrollAuditFinding!]!
  }

  " a payroll form file "
  type PayrollFormFile {
    id: ID!
    fileName: String!
    mimeType: String!
    " the file as base64 "
    encodedContent: String!
    " what the file leaves out or could not fill, by field, worker and month, e.g. Form 126 fields that salary records do not hold, or months without recorded pay that a Form 106 does not cover; empty when nothing is missing "
    warnings: [String!]!
  }

  " kind of a reconciliation line "
  enum PayrollReconciliationKind {
    NET_SALARY
    PENSION_FUND
    TRAINING_FUND
    " one batch transfer paying the deposits of several pension and training funds "
    FUNDS
    SOCIAL_SECURITY
    INCOME_TAX
    " a payment of the charge that no salary record explains "
    UNEXPECTED
  }

  " one counterparty of a salary charge: what the salary records say and what was paid "
  type PayrollReconciliationLine {
    kind: PayrollReconciliationKind!
    " the employee, fund or authority; null when unknown "
    counterparty: FinancialEntity
    expected: Float!
    " outgoing transactions of the charge to the counterparty "
    paid: Float!
    " paid less expected "
    difference: Float!
    matched: Boolean!
    " the month's income tax is not paid in this charge but with the next month's payroll (employers reporting every two months); counts as matched "
    deferred: Boolean!
  }

  " the salary records of a charge against its transactions "
  type PayrollReconciliation {
    balanced: Boolean!
    lines: [PayrollReconciliationLine!]!
    mismatches: [PayrollReconciliationLine!]!
  }

  " what a salary charge's payroll comes to, for a charge with no salary records "
  enum ChargePayrollStatus {
    " the charge has salary records "
    HAS_RECORDS
    " the charge has no payments to tell its month from "
    NO_MONTH
    " the month's salary records are on another charge "
    MONTH_HAS_RECORDS
    " the month's payroll run is finalized onto another charge "
    MONTH_FINALIZED
    " nobody was on the payroll of the month "
    NO_WORKERS
    " the payslips cannot be written as salary records "
    CANNOT_RECORD
    " the payslips' year-to-date amounts leave out an earlier month of the tax year, so they are not attached: a worker has no payslip or salary record of a month they were employed in, or that month was stored only after the run was approved. The reason names the missing months, and the workers when others have the month. Generate the ledgers of the salary charges oldest month first, or enter the missing salary records (insertOrUpdateSalaryRecords); a run approved before that has to be calculated and approved again. A finalized month takes no more records: when a worker is missing from one, the business owner finalizes this month's run by hand "
    EARLIER_MONTH_MISSING
    " the payslips pay what the charge paid: they are ready to be attached (see SalaryCharge.calculatedPayroll) "
    MATCHES
    " the payslips do not pay what the charge paid, so they are not attached "
    DIFFERS
  }

  " where the payslips of a salary charge's calculated payroll come from "
  enum ChargePayrollSource {
    " the approved payroll run of the month "
    APPROVED_RUN
    " a calculation from the workers' facts and the stored payroll history "
    CALCULATED
  }

  " the payroll of a salary charge's month against what the charge paid "
  type ChargeCalculatedPayroll {
    " YYYY-MM: the month before the charge's earliest payment; null when it has none "
    month: String
    status: ChargePayrollStatus!
    source: ChargePayrollSource
    " why the payroll is not attached; null when it matches or the charge has records "
    reason: String
    " the payslips as salary records against the charge's payments; null when not calculated "
    reconciliation: PayrollReconciliation
  }

  extend type SalaryCharge {
    " for a charge with no salary records: the payroll of its month (its approved run, else a calculation) against what it paid. When they match, the business owner or the accountant attaches that payroll by generating the charge's ledger in the app (regenerateLedgerRecords), which finalizes the month. The earlier months of the tax year come first, as each month's payroll is calculated from them. Reading never attaches it: until then Ledger.validate and Ledger.balance answer for the ledger that attaching it gives "
    calculatedPayroll: ChargeCalculatedPayroll!
    " the finalized payroll run written to this charge; null for salary records entered another way "
    payrollRun: PayrollRun
    " each employee's net against the transfers to them, and fund, Bituach Leumi and tax totals against the payments in this charge. Authorities are often paid from another charge, so their lines may show unpaid "
    payrollReconciliation: PayrollReconciliation!
  }
`;
