import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Everyone the business pays (payroll workers): Israeli employees, workers employed through Deel or another employer of record, foreign contractors and consultants. Sorted by name. No pagination "
    workers(filter: WorkersFilter): [Worker!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " One payroll worker by id (the worker's business id); null when the business has no such worker "
    worker(id: UUID!): Worker
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Pension and training fund deposits of every worker in a tax year, month by month, from finalized payroll runs and salary records, with the months a deposit is missing "
    pensionOverview(year: Int!): PensionOverview!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Add a payroll worker. Give businessId to make an existing business (financial entity) a worker, or name to create a new business for them "
    createWorker(input: CreateWorkerInput!): Worker!
      @requiresAuth
      @requiresRole(role: "business_owner")
      @agent
    " Change a worker's personal and employment details. Omitted or null fields keep their values "
    updateWorker(id: UUID!, input: UpdateWorkerInput!): Worker!
      @requiresAuth
      @requiresRole(role: "business_owner")
      @agent
    " Add a version of a worker's employment terms from a month on. A version for the same month replaces it; earlier months keep the versions they had "
    addEmployeeTerms(workerId: UUID!, input: EmployeeTermsInput!): EmployeeTerms!
      @requiresAuth
      @requiresRole(role: "business_owner")
      @agent
    " Add a version of a worker's pension or training fund account from a month on. A version of the same fund kind and month replaces it "
    addEmployeeFundAccount(workerId: UUID!, input: EmployeeFundAccountInput!): EmployeeFundAccount!
      @requiresAuth
      @requiresRole(role: "business_owner")
      @agent
    " Add a version of a worker's tax profile (Form 101 facts) for a tax year, from a month of that year on. A version for the same month replaces it "
    addEmployeeTaxProfile(workerId: UUID!, input: EmployeeTaxProfileInput!): EmployeeTaxProfile!
      @requiresAuth
      @requiresRole(role: "business_owner")
      @agent
    " Record (or clear, with method null) a worker's consent to receive payslips digitally, given outside the app, for example on a signed form "
    recordPayslipConsent(
      workerId: UUID!
      method: PayslipConsentMethod
      " when consent was given; defaults to now "
      consentedAt: DateTime
    ): Worker! @requiresAuth @requiresRole(role: "business_owner")
    " Invite a worker to sign in and see their own payroll (role employee). On acceptance the new login is linked to the worker record. When invitation.emailSent is false, give them the link /accept-invitation/<token> yourself "
    inviteEmployee(workerId: UUID!, email: String!): InviteEmployeePayload!
      @requiresSignIn
      @requiresRole(role: "business_owner")
      @deprecated(
        reason: "Use setUpWorkerSelfService, which also links a worker whose email already signs in to this business"
      )
    " Let a worker sign in and see their own payroll (role employee). When the email already signs in to this business (the owner adding themself as a worker, say), the worker is linked to that login at once: such a member could not accept an invitation. Otherwise they are invited by email "
    setUpWorkerSelfService(
      workerId: UUID!
      email: String!
      " true to invite again somebody who was removed from the business, as in createInvitation "
      inviteRemovedMember: Boolean
    ): WorkerSelfServicePayload! @requiresSignIn @requiresRole(role: "business_owner")
  }

  " kind of worker, by how they are paid "
  enum WorkerEmploymentType {
    " employed in Israel and paid through Accounter payroll runs "
    ISRAELI_EMPLOYEE
    " employed abroad through Deel or another employer of record "
    FOREIGN_EMPLOYEE_PROVIDER
    " a contractor abroad, paid through Deel or by invoice "
    FOREIGN_CONTRACTOR
    " a consultant (Israeli or not) paid by invoice "
    CONSULTANT
  }

  " the service a non-Israeli worker is paid through "
  enum WorkerProvider {
    DEEL
    OTHER
    NONE
  }

  " how a worker consented to receive payslips digitally "
  enum PayslipConsentMethod {
    " the employee consented in the app "
    SELF_SERVICE
    SIGNED_FORM
    EMAIL
    OTHER
  }

  " how pay is set in employment terms "
  enum PayBasis {
    " baseSalary is a monthly salary "
    MONTHLY
    " baseSalary is an hourly rate "
    HOURLY
    " baseSalary is a daily rate "
    DAILY
    " baseSalary is a project or retainer fee "
    PROJECT
  }

  " kind of fund account "
  enum PayrollFundKind {
    PENSION
    " Hebrew: קרן השתלמות "
    TRAINING_FUND
  }

  " marital status for the tax profile "
  enum MaritalStatus {
    SINGLE
    MARRIED
    DIVORCED
    WIDOWED
    SEPARATED
  }

  " the health fund (Hebrew: קופת חולים) a worker is a member of "
  enum HealthFund {
    " Hebrew: כללית "
    CLALIT
    " Hebrew: מכבי "
    MACCABI
    " Hebrew: מאוחדת "
    MEUHEDET
    " Hebrew: לאומית "
    LEUMIT
    " not a member of a health fund "
    NONE
  }

  " kind of other income declared on Form 101 "
  enum OtherIncomeKind {
    OTHER_EMPLOYER
    PARTIAL_JOB
    ALLOWANCE
    SCHOLARSHIP
    PENSION
    OTHER
  }

  " academic degree or professional certificate that grants tax credit points "
  enum AcademicDegreeKind {
    BACHELOR
    MASTER
    DOCTORATE
    PROFESSIONAL_CERTIFICATE
  }

  " filter for workers "
  input WorkersFilter {
    " only these kinds; omitted returns every kind "
    employmentTypes: [WorkerEmploymentType!]
    " only workers employed on this date; omitted returns current and former workers "
    activeOn: TimelessDate
    " case-insensitive match on name, national id or email "
    search: String
  }

  " a payroll worker: anyone the business pays "
  type Worker {
    " the worker's business (financial entity) id, the same id salary records use as employeeId "
    id: UUID!
    " first and last name, or the business name when they are not set "
    name: String!
    firstName: String
    lastName: String
    employmentType: WorkerEmploymentType!
    " Israeli id number (Hebrew: מספר זהות) "
    nationalId: String
    birthDate: TimelessDate
    gender: String
    email: String
    phone: String
    address: String
    " health fund (Hebrew: קופת חולים), printed on Form 101; null when it is not known, and the form then leaves it for the employee to fill in "
    healthFund: HealthFund
    israelResident: Boolean
    " Hebrew: בעל שליטה; changes Bituach Leumi and severance rules "
    controllingShareholder: Boolean!
    " whether the worker's entire salary is an R&D expense (form 973 Part B, R&D employees); null when not stated. A flat flag: the form asks for the tax year only "
    rndEmployee: Boolean
    startDate: TimelessDate!
    " null while still employed "
    endDate: TimelessDate
    " employed today "
    active: Boolean!
    provider: WorkerProvider!
    " the Deel contract the worker's costs come from "
    deelContractId: String
    " the currency the worker is paid in; null for the business's local currency "
    currency: Currency
    notes: String
    bankAccount: WorkerBankAccount
    " the worker has a login of their own in this business "
    hasLogin: Boolean!
    " an invitation to the worker is waiting to be accepted "
    invitationPending: Boolean!
    " consent to receive payslips digitally; null when not given "
    payslipConsent: PayslipConsent
    " employment terms in force in a month (YYYY-MM); the current month when omitted "
    terms(month: String): EmployeeTerms
    " every version of the employment terms, newest first "
    termsHistory: [EmployeeTerms!]!
    " fund accounts in force in a month (YYYY-MM), one per kind; the current month when omitted "
    fundAccounts(month: String): [EmployeeFundAccount!]!
    " every version of every fund account, newest first "
    fundAccountsHistory: [EmployeeFundAccount!]!
    " the tax profile in force in a month (YYYY-MM); the current month when omitted "
    taxProfile(month: String): EmployeeTaxProfile
    " every tax profile version, newest first "
    taxProfiles: [EmployeeTaxProfile!]!
    " month inputs (days, one-off pay) in a range of months (YYYY-MM, both included), newest first "
    monthInputs(fromMonth: String, toMonth: String): [PayrollMonthInputs!]!
    " payslips of finalized payroll runs, newest first; only of one tax year when year is given "
    payslips(year: Int): [Payslip!]!
  }

  " a worker's bank account for salary transfers "
  type WorkerBankAccount {
    bankNumber: Int
    branchNumber: Int
    accountNumber: Int
  }

  " a recorded consent to digital payslips "
  type PayslipConsent {
    consentedAt: DateTime!
    method: PayslipConsentMethod!
  }

  " a version of a worker's employment terms, in force from effectiveFrom until a later version "
  type EmployeeTerms {
    id: UUID!
    " first month in force, YYYY-MM "
    effectiveFrom: String!
    payBasis: PayBasis!
    " monthly salary, or the hourly or daily rate, or the fee, by payBasis "
    baseSalary: Float!
    " null for the business's local currency "
    currency: Currency
    " position size as a percentage (100 is full time) "
    jobPercentage: Float!
    workDaysPerWeek: Int!
    " monthly pay for global overtime (Hebrew: שעות נוספות גלובליות) "
    globalOvertimeAmount: Float
    globalOvertimePensionable: Boolean!
    " recurring allowances paid every month (travel, phone, meals) "
    allowances: [PayComponent!]!
    " recurring benefits in kind (car, phone) whose value is taxed but not paid "
    benefits: [BenefitInKind!]!
    notes: String
    createdAt: DateTime!
  }

  " a paid pay component "
  type PayComponent {
    " e.g. BONUS, DIFFERENCE, GIFT, TRAVEL, PHONE, MEALS, OTHER "
    code: String!
    label: String
    amount: Float!
    " pension contributions are calculated on it "
    pensionable: Boolean!
    " part of the taxable income "
    taxable: Boolean!
  }

  " a benefit in kind: not paid, but its value is taxable income (Hebrew: זקיפת שווי) "
  type BenefitInKind {
    " e.g. CAR, PHONE, MEALS, OTHER "
    code: String!
    label: String
    value: Float!
  }

  " a version of a worker's pension or training fund account, in force from effectiveFrom "
  type EmployeeFundAccount {
    id: UUID!
    kind: PayrollFundKind!
    " the fund's business id (allPensionFunds / allTrainingFunds); null for a version that closes the account "
    fundId: UUID
    fundName: String
    " first month in force, YYYY-MM "
    effectiveFrom: String!
    " false when this version closes the account "
    active: Boolean!
    policyNumber: String
    memberId: String
    " when the worker joined the fund "
    fundStartDate: TimelessDate
    " employee contribution, percent of the pensionable salary "
    employeeRate: Float!
    " employer contribution, percent "
    employerRate: Float!
    " employer severance contribution (Hebrew: פיצויים), percent; pension only "
    severanceRate: Float!
    " disability insurance (Hebrew: אובדן כושר עבודה), percent, included in the employer rate "
    disabilityRate: Float!
    " section 14 arrangement: severance deposits replace severance pay "
    section14: Boolean!
    " the day section 14 starts to apply, when it was agreed after the employment started; null when it applies from the start of employment, or not at all "
    section14From: TimelessDate
    " percent of severance pay section 14 covers (for example 72 or 100) "
    section14Coverage: Float
    " salary above which no contribution is made; training funds often stop at the tax-exempt ceiling "
    salaryCap: Float
    notes: String
  }

  " a version of a worker's tax profile: the Form 101 facts of a tax year "
  type EmployeeTaxProfile {
    id: UUID!
    taxYear: Int!
    " first month in force, YYYY-MM, within taxYear "
    effectiveFrom: String!
    maritalStatus: MaritalStatus
    spouseHasIncome: Boolean
    " a parent in a single-parent family (Hebrew: הורה במשפחה חד-הורית): one more credit point when a child lives with them "
    singleParent: Boolean!
    " the other parent died or is not registered (Hebrew: הורה יחיד): the credit points of both parents "
    soleParent: Boolean!
    " the worker's share, in percent, in the cost of children who live with the other parent; up to one credit point. Null when they take no part "
    childMaintenancePercent: Float
    " days of reserve duty (Hebrew: מילואים) as a combat soldier in the year before taxYear, by the army certificate; credit points from 2026. Null when not stated "
    combatReserveDaysPreviousYear: Int
    children: [TaxProfileChild!]!
    " the worker is disabled or blind (income tax exemption) "
    disabled: Boolean!
    newImmigrantSince: TimelessDate
    returningResidentSince: TimelessDate
    " release date from regular military or national service "
    dischargedSoldierRelease: TimelessDate
    " length of that service in months. Null when not stated: payroll then gives no credit points for it "
    militaryServiceMonths: Int
    degrees: [TaxProfileDegree!]!
    " eligible town (Hebrew: יישוב מזכה) "
    eligibleTown: String
    eligibleTownSince: TimelessDate
    " pays alimony to a former spouse, not child support; one credit point when the worker is married now "
    paysAlimony: Boolean!
    " this is the worker's main job, where credit points are used "
    mainEmployer: Boolean!
    hasOtherIncome: Boolean!
    otherIncomeKind: OtherIncomeKind
    " tax coordination certificates (Hebrew: תיאום מס) "
    coordinationCertificates: [TaxCoordinationCertificate!]!
    " credit points the Tax Authority granted, overriding the calculated ones "
    authorityCreditPoints: Float
    " the signed Form 101 document "
    signedDocumentId: UUID
    signedAt: TimelessDate
    notes: String
  }

  " a child on the tax profile "
  type TaxProfileChild {
    birthDate: TimelessDate!
    inCustody: Boolean!
    receivesChildAllowance: Boolean!
    disabled: Boolean!
  }

  " a degree on the tax profile "
  type TaxProfileDegree {
    kind: AcademicDegreeKind!
    completedOn: TimelessDate!
  }

  " a tax coordination certificate (Hebrew: אישור תיאום מס) "
  type TaxCoordinationCertificate {
    reference: String
    validFrom: TimelessDate!
    validTo: TimelessDate!
    " withholding rate in this job, as a percentage "
    taxRate: Float
    " credit points to use in this job "
    creditPointsHere: Float
    " income in this job up to which the rate applies "
    ceilingAmount: Float
    notes: String
  }

  " result of inviteEmployee "
  type InviteEmployeePayload {
    worker: Worker!
    " the invitation, with its one-time token for the link "
    invitation: InvitationPayload!
  }

  " result of setUpWorkerSelfService "
  type WorkerSelfServicePayload {
    worker: Worker!
    " the invitation, with its one-time token for the link /accept-invitation/<token>. When its emailSent is false, give the link to the worker yourself. Null when the email already signs in to this business: the worker was then linked to that login directly (worker.hasLogin) "
    invitation: InvitationPayload
  }

  " a payroll worker to add "
  input CreateWorkerInput {
    " an existing business (financial entity) to make a worker; omit to create one from name "
    businessId: UUID
    " the name of the business to create when businessId is omitted "
    name: String
    " country of the business to create; defaults to Israel "
    country: CountryCode
    employmentType: WorkerEmploymentType!
    firstName: String
    lastName: String
    nationalId: String
    birthDate: TimelessDate
    gender: String
    email: String
    phone: String
    address: String
    israelResident: Boolean
    controllingShareholder: Boolean
    startDate: TimelessDate!
    endDate: TimelessDate
    provider: WorkerProvider
    deelContractId: String
    currency: Currency
    notes: String
    bankNumber: Int
    branchNumber: Int
    accountNumber: Int
  }

  " changes to a payroll worker; omitted or null fields keep their values "
  input UpdateWorkerInput {
    employmentType: WorkerEmploymentType
    firstName: String
    lastName: String
    nationalId: String
    birthDate: TimelessDate
    gender: String
    email: String
    phone: String
    address: String
    " health fund (Hebrew: קופת חולים), printed on Form 101; once stated it can be changed but not cleared "
    healthFund: HealthFund
    israelResident: Boolean
    controllingShareholder: Boolean
    " whether the worker's entire salary is an R&D expense (form 973 Part B row 14); once stated it can be changed but not cleared "
    rndEmployee: Boolean
    startDate: TimelessDate
    endDate: TimelessDate
    provider: WorkerProvider
    deelContractId: String
    currency: Currency
    " replaces the stored notes. Agents cannot read those: ask the user before replacing them "
    notes: String
    bankNumber: Int
    branchNumber: Int
    accountNumber: Int
  }

  " a pay component to store "
  input PayComponentInput {
    code: String!
    label: String
    amount: Float!
    " defaults to false "
    pensionable: Boolean
    " defaults to true "
    taxable: Boolean
  }

  " a benefit in kind to store "
  input BenefitInKindInput {
    code: String!
    label: String
    value: Float!
  }

  " a version of employment terms "
  input EmployeeTermsInput {
    " first month in force, YYYY-MM "
    effectiveFrom: String!
    " defaults to MONTHLY "
    payBasis: PayBasis
    baseSalary: Float!
    currency: Currency
    " defaults to 100 "
    jobPercentage: Float
    " defaults to 5 "
    workDaysPerWeek: Int
    globalOvertimeAmount: Float
    globalOvertimePensionable: Boolean
    allowances: [PayComponentInput!]
    benefits: [BenefitInKindInput!]
    " when this replaces a version of the same month, leaving the notes out keeps the stored ones and null clears them "
    notes: String
  }

  " a version of a fund account "
  input EmployeeFundAccountInput {
    kind: PayrollFundKind!
    " required unless active is false "
    fundId: UUID
    " first month in force, YYYY-MM "
    effectiveFrom: String!
    " false closes the account from effectiveFrom; defaults to true "
    active: Boolean
    policyNumber: String
    memberId: String
    fundStartDate: TimelessDate
    employeeRate: Float!
    employerRate: Float!
    " pension only; defaults to 0 "
    severanceRate: Float
    disabilityRate: Float
    " section 14 arrangement: severance deposits replace severance pay; pension only, defaults to false "
    section14: Boolean
    " the day section 14 starts to apply, when it was agreed after the employment started; leave out when it applies from the start of employment. The pension files report it to the fund "
    section14From: TimelessDate
    section14Coverage: Float
    salaryCap: Float
    " when this replaces a version of the same month, leaving the notes out keeps the stored ones and null clears them "
    notes: String
  }

  " a child on the tax profile "
  input TaxProfileChildInput {
    birthDate: TimelessDate!
    inCustody: Boolean!
    receivesChildAllowance: Boolean!
    disabled: Boolean
  }

  " a degree on the tax profile "
  input TaxProfileDegreeInput {
    kind: AcademicDegreeKind!
    completedOn: TimelessDate!
  }

  " a tax coordination certificate "
  input TaxCoordinationCertificateInput {
    reference: String
    validFrom: TimelessDate!
    validTo: TimelessDate!
    taxRate: Float
    creditPointsHere: Float
    ceilingAmount: Float
    " when this replaces a version of the same month, leaving the notes out keeps those of the same certificate (same reference and dates) and null clears them "
    notes: String
  }

  " a version of the tax profile (Form 101 facts) "
  input EmployeeTaxProfileInput {
    taxYear: Int!
    " first month in force, YYYY-MM within taxYear; defaults to January of taxYear "
    effectiveFrom: String
    maritalStatus: MaritalStatus
    spouseHasIncome: Boolean
    singleParent: Boolean
    " the other parent died or is not registered "
    soleParent: Boolean
    " share, in percent, in the cost of children who live with the other parent "
    childMaintenancePercent: Float
    " days of reserve duty as a combat soldier in the year before taxYear "
    combatReserveDaysPreviousYear: Int
    children: [TaxProfileChildInput!]
    disabled: Boolean
    newImmigrantSince: TimelessDate
    returningResidentSince: TimelessDate
    " release date from regular military or national service "
    dischargedSoldierRelease: TimelessDate
    " length of that service in months; payroll gives no credit points for the service without it "
    militaryServiceMonths: Int
    degrees: [TaxProfileDegreeInput!]
    eligibleTown: String
    eligibleTownSince: TimelessDate
    " alimony to a former spouse, not child support "
    paysAlimony: Boolean
    " defaults to true "
    mainEmployer: Boolean
    hasOtherIncome: Boolean
    otherIncomeKind: OtherIncomeKind
    coordinationCertificates: [TaxCoordinationCertificateInput!]
    authorityCreditPoints: Float
    signedDocumentId: UUID
    signedAt: TimelessDate
    " when this replaces a version of the same month, leaving the notes out keeps the stored ones and null clears them "
    notes: String
  }

  " pension and training fund deposits of a tax year "
  type PensionOverview {
    id: ID!
    year: Int!
    workers: [PensionOverviewWorker!]!
    totals: PensionDepositTotals!
  }

  " one worker's deposits in the year "
  type PensionOverviewWorker {
    worker: Worker!
    " the pension fund account in force at the end of the year (or today) "
    pensionAccount: EmployeeFundAccount
    " the training fund account in force at the end of the year (or today) "
    trainingFundAccount: EmployeeFundAccount
    months: [PensionMonthDeposit!]!
    totals: PensionDepositTotals!
    " months (YYYY-MM) the worker was employed, up to last month, with no pension deposit "
    missingMonths: [String!]!
  }

  " where a month's deposits come from "
  enum PensionDepositSource {
    PAYROLL_RUN
    SALARY_RECORD
  }

  " deposits of one month "
  type PensionMonthDeposit {
    " YYYY-MM "
    month: String!
    source: PensionDepositSource!
    pensionFundId: UUID
    trainingFundId: UUID
    pensionEmployee: Float!
    pensionEmployer: Float!
    severance: Float!
    trainingFundEmployee: Float!
    trainingFundEmployer: Float!
    total: Float!
  }

  " sums of deposits "
  type PensionDepositTotals {
    pensionEmployee: Float!
    pensionEmployer: Float!
    severance: Float!
    trainingFundEmployee: Float!
    trainingFundEmployer: Float!
    total: Float!
  }
`;
