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

  extend type Query {
    " Opening (or corrected) vacation and sick day balances of an employee, by month ascending "
    employeeLeaveBalances(
      " the employee's business id "
      employeeId: UUID!
    ): [EmployeeLeaveBalance!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Set an employee's vacation and/or sick day balances at the end of a month, replacing an entry of the same month. Use it when salary history does not reach back to the start date (an opening balance, from the previous payroll provider's payslip) or to correct the balance. The payroll engine and the vacation reserve start from the latest entry, so an entry in a closed year changes that year's reserve when it is regenerated "
    setEmployeeLeaveBalance(input: EmployeeLeaveBalanceInput!): EmployeeLeaveBalance!
      @requiresAuth
      @requiresRole(role: "business_owner")
      @agent
    " Remove an employee's opening balance entry of a month; returns false when there was none "
    deleteEmployeeLeaveBalance(
      " the employee's business id "
      employeeId: UUID!
      " YYYY-MM of the entry "
      asOfMonth: String!
    ): Boolean! @requiresAuth @requiresRole(role: "business_owner") @agent(destructive: true)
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
    " vacation days earned in the month: same as vacationDaysAccrued "
    addedVacationDays: Float @deprecated(reason: "Use vacationDaysAccrued.")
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
    " position size as a percentage (100 means full time), or 0 for a worker paid by the hour: the share of a full-time job is then taken from the hours. A new record that leaves it out gets 100 "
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
    " vacation days earned in the month, in full working days (the statutory days by job percentage). Leave empty to use the statutory accrual "
    vacationDaysAccrued: Float
    " vacation days used in the month, in full working days (a job percentage below 100 is read as fewer full days a week). Required for the vacation reserve, which reports months without it "
    vacationDaysTaken: Float
    " vacation days paid out in the month (vacationTakeout is the amount) "
    vacationDaysRedeemed: Float
    " vacation days balance at the end of the month, in full working days; 0 or more. Leave empty when the payslip does not show it: the balance is then computed from earlier months. Days taken go in vacationDaysTaken, not here "
    vacationDaysBalance: Float
    " sick days earned in the month. Leave empty to use the statutory 1.5 days by job percentage "
    sicknessDaysAccrued: Float
    " sick days used in the month "
    sicknessDaysTaken: Float
    " sick days balance at the end of the month; 0 or more. Leave empty when the payslip does not show it. Days taken go in sicknessDaysTaken, not here "
    sicknessDaysBalance: Float
  }

  " Changes to the salary record of one employee for one month. employeeId and month select the record and cannot be changed; every other field is optional and keeps its value when omitted or null. Field meanings are the same as in SalaryRecordInput. "
  input SalaryRecordEditInput {
    " vacation days earned in the month: same as vacationDaysAccrued "
    addedVacationDays: Float @deprecated(reason: "Use vacationDaysAccrued.")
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
    " position size as a percentage (100 means full time), or 0 for a worker paid by the hour: the share of a full-time job is then taken from the hours "
    jobPercentage: Float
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
    " vacation days earned in the month, in full working days (the statutory days by job percentage). Leave empty to use the statutory accrual "
    vacationDaysAccrued: Float
    " vacation days used in the month, in full working days (a job percentage below 100 is read as fewer full days a week). Required for the vacation reserve, which reports months without it "
    vacationDaysTaken: Float
    " vacation days paid out in the month (vacationTakeout is the amount) "
    vacationDaysRedeemed: Float
    " vacation days balance at the end of the month, in full working days; 0 or more. Leave empty when the payslip does not show it: the balance is then computed from earlier months. Days taken go in vacationDaysTaken, not here "
    vacationDaysBalance: Float
    " sick days earned in the month. Leave empty to use the statutory 1.5 days by job percentage "
    sicknessDaysAccrued: Float
    " sick days used in the month "
    sicknessDaysTaken: Float
    " sick days balance at the end of the month; 0 or more. Leave empty when the payslip does not show it. Days taken go in sicknessDaysTaken, not here "
    sicknessDaysBalance: Float
  }

  " result of insertSalaryRecords and insertOrUpdateSalaryRecords: the saved records, or CommonError with the failure message "
  union InsertSalaryRecordsResult = InsertSalaryRecordsSuccessfulResult | CommonError

  " successful result of insertSalaryRecords and insertOrUpdateSalaryRecords"
  type InsertSalaryRecordsSuccessfulResult {
    " the records as saved "
    salaryRecords: [Salary!]!
  }

  " result of updateSalaryRecord: the updated record, or CommonError with the failure message "
  union UpdateSalaryRecordResult = UpdateSalaryRecordSuccessfulResult | CommonError

  " successful result of updateSalaryRecord"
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

  " a salary (payroll) record of one employee for one month. It has no id: employee and month identify it. Amounts are in the local currency of the business that owns the record, and a component that was not recorded reads as 0"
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
    " position size as a percentage (100 means full time), or 0 for a worker paid by the hour: the share of a full-time job is then taken from the hours "
    jobPercentage: Float!
    " hours worked in the month; null when not recorded "
    hours: Float
    " pay per hour; null when not recorded "
    hourlyRate: FinancialAmount
    " days worked in the month; null when not recorded "
    workDays: Float
    sicknessDays: SicknessDays
    " where the record came from; null for records written before sources were recorded (December 2026) "
    source: SalaryRecordSource
  }

  " vacation days figures of a salary record, in full working days; each is null when the record does not say "
  type VacationDays {
    " vacation days earned in the month "
    accrued: Float
    " vacation days earned in the month: same as accrued "
    added: Float @deprecated(reason: "Use accrued.")
    " vacation days used in the month "
    taken: Float
    " vacation days paid out in the month "
    redeemed: Float
    " vacation days balance at the end of the month, as recorded (the payroll engine records it; an imported month usually does not) "
    balance: Float
  }

  " sickness days figures of a salary record; each is null when the record does not say "
  type SicknessDays {
    " sick days earned in the month "
    accrued: Float
    " sick days used in the month "
    taken: Float
    " sick days balance at the end of the month, as recorded "
    balance: Float
  }

  " where a salary record came from "
  enum SalaryRecordSource {
    " the payroll spreadsheet import "
    IMPORT
    " a finalized payroll run "
    PAYROLL_ENGINE
    " the salary form or a salary mutation "
    MANUAL
  }

  " an employee's vacation and sick day balances at the end of a month: an opening balance for history that does not start at the start date, or a correction. The balance walk (payroll and the vacation reserve) starts from the latest one "
  type EmployeeLeaveBalance {
    id: UUID!
    " the employee's business id "
    employeeId: UUID!
    " YYYY-MM: the balances are the ones at the end of this month, after its accrual and use "
    asOfMonth: String!
    " vacation days balance, in full working days; null when this entry does not set it "
    vacationDays: Float
    " sick days balance; null when this entry does not set it "
    sicknessDays: Float
    " free-text note, such as where the figure came from "
    note: String
  }

  " an employee's vacation and sick day balances at the end of a month; at least one of the two "
  input EmployeeLeaveBalanceInput {
    " the employee's business id "
    employeeId: UUID!
    " YYYY-MM: the month whose end the balances are at "
    asOfMonth: String!
    " vacation days balance, in full working days. On an existing entry, leaving it out keeps the stored value and null clears it "
    vacationDays: Float
    " sick days balance. On an existing entry, leaving it out keeps the stored value and null clears it "
    sicknessDays: Float
    " where the figure came from, such as the previous payroll provider's payslip. On an existing entry, leaving it out keeps the stored note and null clears it "
    note: String
  }
`;
