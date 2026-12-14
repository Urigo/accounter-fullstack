import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Salary (payroll) records attached to a charge, normally a payroll charge of one month. Empty list when the charge has none. "
    salaryRecordsByCharge(chargeId: UUID!): [Salary!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Salary (payroll) records of a range of months, sorted by month ascending. Only the year and month of each date are used and both ends are inclusive, so 2024-01-15 to 2024-03-01 returns January to March 2024. No pagination. "
    salaryRecordsByDates(
      " first month to include (YYYY-MM-DD; the day is ignored) "
      fromDate: TimelessDate!
      " last month to include (YYYY-MM-DD; the day is ignored) "
      toDate: TimelessDate!
      " only records of these employees (employee business ids); omitted or null returns all employees "
      employeeIDs: [UUID!]
    ): [Salary!]! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Add monthly salary (payroll) records, one per employee and month. Returns the inserted records, or CommonError when the insert fails, for example because a record already exists for that employee and month; the records are inserted together, so either all are added or none. To change an existing record use updateSalaryRecord, or insertOrUpdateSalaryRecords to add or change in one call. "
    insertSalaryRecords(salaryRecords: [SalaryRecordInput!]!): InsertSalaryRecordsResult!
      @requiresAuth
      @requiresRole(role: "business_owner")
      @agent
    " Update the salary record of one employee for one month, identified by employeeId and month. Fields that are omitted or null keep their values, so a value cannot be cleared. Returns the updated record, or CommonError when no record exists for that employee and month. "
    updateSalaryRecord(salaryRecord: SalaryRecordEditInput!): UpdateSalaryRecordResult!
      @requiresAuth
      @requiresRole(role: "business_owner")
      @agent
    " For each record, update the existing salary record of that employee and month (omitted or null fields keep their values) or insert a new one when none exists. month must be exactly YYYY-MM here: unlike the other salary mutations it is not normalized. Records are saved one by one, so when CommonError is returned some of them may already be saved. "
    insertOrUpdateSalaryRecords(salaryRecords: [SalaryRecordInput!]!): InsertSalaryRecordsResult!
      @requiresAuth
      @requiresRole(role: "business_owner")
      @agent
    " Import one month of salary records from a payroll spreadsheet (xlsx) and attach them to the given charge; returns true. The file must have the expected Hebrew payroll summary sheet (named ריכוז נתוני שכר): the month in cell D2 as MM/YYYY and one column per employee, keyed by national id. Fails when an employee or a pension or training fund in the file is not known, or when a salary record already exists for one of the employees in that month. "
    insertSalaryRecordsFromFile(
      " the payroll spreadsheet, as a multipart file upload "
      file: FileScalar!
      " the existing charge (normally the month's payroll charge) to attach the records to "
      chargeId: UUID!
    ): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
      @deprecated(
        reason: "Payroll is now calculated in Accounter: use createPayrollRun and finalizePayrollRun, which write the salary records of the month. Kept for importing months calculated elsewhere."
      )
  }

  " A salary (payroll) record of one employee for one month. Amounts are positive numbers in the business's local currency. The ledger of the payroll charge is built from these components. "
  input SalaryRecordInput {
    " vacation days added in the month "
    addedVacationDays: Float
    " base gross salary. Required for the payroll charge's ledger, which fails without it "
    baseSalary: Float
    " bonus pay, part of the gross salary "
    bonus: Float
    " the payroll charge this record belongs to "
    chargeId: UUID
    " severance (compensation) contribution paid by the employer "
    compensationsEmployerAmount: Float
    " employer severance contribution rate, as a percentage (6 means 6%) "
    compensationsEmployerPercentage: Float
    " net pay transferred to the employee. Stored as given: the ledger computes the net pay from the other components instead "
    directPaymentAmount: Float!
    " free-text employee reference (the payroll file import stores the national id). It does not identify the employee, employeeId does "
    employee: String
    " the employee's business id, as returned by employeesByEmployerId "
    employeeId: UUID!
    " business id of the employing business "
    employer: UUID!
    " gifts, part of the gross salary "
    gift: Float
    " pay for global overtime (Hebrew: שעות נוספות גלובליות), part of the gross salary "
    globalAdditionalHours: Float
    " health insurance contribution deducted from the employee "
    healthPaymentAmount: Float
    " hourly rate "
    hourlyRate: Float
    " hours worked in the month "
    hours: Float
    " position size as a percentage (100 means full time) "
    jobPercentage: Float
    " salary month as YYYY-MM "
    month: String!
    " pension contribution deducted from the employee "
    pensionEmployeeAmount: Float
    " employee pension contribution rate, as a percentage "
    pensionEmployeePercentage: Float
    " pension contribution paid by the employer "
    pensionEmployerAmount: Float
    " employer pension contribution rate, as a percentage "
    pensionEmployerPercentage: Float
    " the pension fund (an id from allPensionFunds). The ledger needs it when there are pension or severance contributions "
    pensionFundId: UUID
    " convalescence pay (Hebrew: הבראה), part of the gross salary "
    recovery: Float
    " sick days figure as reported by payroll; the payroll file import stores the month's sick days used as a negative number "
    sicknessDaysBalance: Float
    " social security (national insurance) deducted from the employee "
    socialSecurityAmountEmployee: Float
    " social security (national insurance) paid by the employer "
    socialSecurityAmountEmployer: Float
    " income tax withheld from the employee "
    taxAmount: Float
    " training fund contribution deducted from the employee "
    trainingFundEmployeeAmount: Float
    " employee training fund contribution rate, as a percentage "
    trainingFundEmployeePercentage: Float
    " training fund contribution paid by the employer "
    trainingFundEmployerAmount: Float
    " employer training fund contribution rate, as a percentage "
    trainingFundEmployerPercentage: Float
    " the training fund (an id from allTrainingFunds). The ledger needs it when there are training fund contributions "
    trainingFundId: UUID
    " reimbursed travel and subsistence expenses, part of the gross salary "
    travelAndSubsistence: Float
    " vacation days figure as reported by payroll; the payroll file import stores the month's vacation days used as a negative number "
    vacationDaysBalance: Float
    " payout of unused vacation days, part of the gross salary "
    vacationTakeout: Float
    " pay for days of reserve duty (Hebrew: תגמולי מילואים), part of the gross salary; Bituach Leumi refunds it to the employer "
    reserveDutyPay: Float
    " deductions from the net that settle a debt of the employee to the employer, such as an advance repaid (Hebrew: ניכויי רשות); the employee is transferred the net less these "
    voluntaryDeductions: Float
    " days worked in the month "
    workDays: Float
    " notional (imputed) income: the taxable value of employer training fund and pension contributions, as a whole number (Hebrew: זקיפות) "
    zkufot: Int
  }

  " Changes to the salary record of one employee for one month. employeeId and month select the record and cannot be changed; every other field is optional and keeps its value when omitted or null. Field meanings are the same as in SalaryRecordInput. "
  input SalaryRecordEditInput {
    " vacation days added in the month "
    addedVacationDays: Float
    " base gross salary "
    baseSalary: Float
    " bonus pay, part of the gross salary "
    bonus: Float
    " the payroll charge this record belongs to "
    chargeId: UUID
    " severance (compensation) contribution paid by the employer "
    compensationsEmployerAmount: Float
    " employer severance contribution rate, as a percentage "
    compensationsEmployerPercentage: Float
    " net pay transferred to the employee "
    directPaymentAmount: Float
    " business id of the employee whose record to update "
    employeeId: UUID!
    " business id of the employing business "
    employer: UUID
    " gifts, part of the gross salary "
    gift: Float
    " pay for global overtime (Hebrew: שעות נוספות גלובליות), part of the gross salary "
    globalAdditionalHours: Float
    " health insurance contribution deducted from the employee "
    healthPaymentAmount: Float
    " hourly rate "
    hourlyRate: Float
    " hours worked in the month "
    hours: Float
    " month of the record to update, as YYYY-MM (a YYYY-MM-DD date is cut to its month) "
    month: String!
    " pension contribution deducted from the employee "
    pensionEmployeeAmount: Float
    " employee pension contribution rate, as a percentage "
    pensionEmployeePercentage: Float
    " pension contribution paid by the employer "
    pensionEmployerAmount: Float
    " employer pension contribution rate, as a percentage "
    pensionEmployerPercentage: Float
    " the pension fund (an id from allPensionFunds) "
    pensionFundId: UUID
    " convalescence pay, part of the gross salary "
    recovery: Float
    " sick days figure as reported by payroll "
    sicknessDaysBalance: Float
    " social security (national insurance) deducted from the employee "
    socialSecurityAmountEmployee: Float
    " social security (national insurance) paid by the employer "
    socialSecurityAmountEmployer: Float
    " income tax withheld from the employee "
    taxAmount: Float
    " training fund contribution deducted from the employee "
    trainingFundEmployeeAmount: Float
    " employee training fund contribution rate, as a percentage "
    trainingFundEmployeePercentage: Float
    " training fund contribution paid by the employer "
    trainingFundEmployerAmount: Float
    " employer training fund contribution rate, as a percentage "
    trainingFundEmployerPercentage: Float
    " the training fund (an id from allTrainingFunds) "
    trainingFundId: UUID
    " reimbursed travel and subsistence expenses, part of the gross salary "
    travelAndSubsistence: Float
    " vacation days figure as reported by payroll "
    vacationDaysBalance: Float
    " payout of unused vacation days, part of the gross salary "
    vacationTakeout: Float
    " pay for days of reserve duty (Hebrew: תגמולי מילואים), part of the gross salary; Bituach Leumi refunds it to the employer "
    reserveDutyPay: Float
    " deductions from the net that settle a debt of the employee to the employer, such as an advance repaid (Hebrew: ניכויי רשות); the employee is transferred the net less these "
    voluntaryDeductions: Float
    " days worked in the month "
    workDays: Float
    " notional (imputed) income: the taxable value of employer training fund and pension contributions, as a whole number "
    zkufot: Int
  }

  " result of insertSalaryRecords and insertOrUpdateSalaryRecords: the saved records, or CommonError with the failure message "
  union InsertSalaryRecordsResult = InsertSalaryRecordsSuccessfulResult | CommonError

  " successful result of insertSalaryRecords and insertOrUpdateSalaryRecords" # eslint-disable-next-line @graphql-eslint/strict-id-in-types -- no current solution for this
  type InsertSalaryRecordsSuccessfulResult {
    " the records as saved "
    salaryRecords: [Salary!]!
  }

  " result of updateSalaryRecord: the updated record, or CommonError with the failure message "
  union UpdateSalaryRecordResult = UpdateSalaryRecordSuccessfulResult | CommonError

  " successful result of updateSalaryRecord" # eslint-disable-next-line @graphql-eslint/strict-id-in-types -- no current solution for this
  type UpdateSalaryRecordSuccessfulResult {
    " the record after the update "
    salaryRecord: Salary!
  }

  extend type SalaryCharge {
    " salary records attached to this payroll charge "
    salaryRecords: [Salary!]!
    " the employees who have a salary record on this charge "
    employees: [LtdFinancialEntity!]!
  }

  " a salary (payroll) record of one employee for one month. It has no id: employee and month identify it. Amounts are in the local currency of the business that owns the record, and a component that was not recorded reads as 0" # eslint-disable-next-line @graphql-eslint/strict-id-in-types -- no current solution for this
  type Salary {
    " salary month as YYYY-MM "
    month: String!
    " net pay transferred to the employee "
    directAmount: FinancialAmount!
    " base gross salary; null when not recorded "
    baseAmount: FinancialAmount
    employee: LtdFinancialEntity
    " the employing business "
    employer: LtdFinancialEntity
    " the pension fund; null when none is set "
    pensionFund: LtdFinancialEntity
    " pension contribution deducted from the employee "
    pensionEmployeeAmount: FinancialAmount
    " employee pension contribution rate, as a percentage "
    pensionEmployeePercentage: Float
    " pension contribution paid by the employer "
    pensionEmployerAmount: FinancialAmount
    " employer pension contribution rate, as a percentage "
    pensionEmployerPercentage: Float
    " severance (compensation) contribution paid by the employer "
    compensationsAmount: FinancialAmount
    " employer severance contribution rate, as a percentage "
    compensationsPercentage: Float
    " the training fund; null when none is set "
    trainingFund: LtdFinancialEntity
    " training fund contribution deducted from the employee "
    trainingFundEmployeeAmount: FinancialAmount
    " employee training fund contribution rate, as a percentage "
    trainingFundEmployeePercentage: Float
    " training fund contribution paid by the employer "
    trainingFundEmployerAmount: FinancialAmount
    " employer training fund contribution rate, as a percentage "
    trainingFundEmployerPercentage: Float
    " social security (national insurance) deducted from the employee "
    socialSecurityEmployeeAmount: FinancialAmount
    " social security (national insurance) paid by the employer "
    socialSecurityEmployerAmount: FinancialAmount
    " income tax withheld from the employee "
    incomeTaxAmount: FinancialAmount
    " health insurance contribution deducted from the employee "
    healthInsuranceAmount: FinancialAmount
    " the charge this record is attached to; null when not attached "
    charge: SalaryCharge
    " pay for global overtime "
    globalAdditionalHoursAmount: FinancialAmount
    bonus: FinancialAmount
    " gifts "
    gift: FinancialAmount
    " reimbursed travel and subsistence expenses "
    travelAndSubsistence: FinancialAmount
    " convalescence pay "
    recovery: FinancialAmount
    " notional (imputed) income: the taxable value of employer training fund and pension contributions (the zkufot input field) "
    notionalExpense: FinancialAmount
    vacationDays: VacationDays
    " payout of unused vacation days "
    vacationTakeout: FinancialAmount
    " pay for days of reserve duty (Hebrew: תגמולי מילואים), part of the gross salary "
    reserveDutyPay: FinancialAmount
    " deductions from the net that settle a debt of the employee, such as an advance repaid; the transfer is the net less these "
    voluntaryDeductions: FinancialAmount
    " days worked in the month; null when not recorded "
    workDays: Float
    sicknessDays: SicknessDays
  }

  " vacation days figures of a salary record "
  type VacationDays {
    " vacation days added in the month (addedVacationDays); null when not recorded "
    added: Float
    " not populated: always null "
    taken: Float
    " the stored vacationDaysBalance; null when not recorded "
    balance: Float
  }

  " sickness days figures of a salary record "
  type SicknessDays {
    " the stored sicknessDaysBalance; null when not recorded "
    balance: Float
  }
`;
