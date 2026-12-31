import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The vacation reserve (provision for unused vacation days) at the end of a year, employee by employee: the schedule behind the vacation reserve charge. Each line shows where the balance starts (a recorded month-end balance, an opening balance, or the start of work), the days accrued, taken and redeemed after it, the year-end days, the daily wage (checked against the December salary record), the vacation pay, the employer costs on it when the business includes them, and the provision. Lines that cannot be calculated list their problems (the charge's ledger then fails with them); warnings need a look but do not stop it. Amounts are in the business's local currency. The divisors and the employer costs are set in the admin context (vacationReserveDivisorFiveDayWeek, vacationReserveDivisorSixDayWeek; vacationReserveIncludeEmployerCosts turns employer costs on, vacationReserveEmployerCostRate sets a flat rate for them) "
    vacationReserveSchedule(
      " the calendar year whose end the reserve is at "
      year: Int!
    ): VacationReserveSchedule!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " the vacation reserve at the end of a year: one line per employee employed at year end "
  type VacationReserveSchedule {
    " vacation-reserve:<owner>:<year> "
    id: ID!
    " the calendar year "
    year: Int!
    " the reserve at year end, the sum of the lines; null when a line cannot be calculated "
    totalReserve: Float
    " the reserve booked before the year end "
    previousReserve: Float!
    " what the year's charge books: the total less the previous reserve; null when the total is "
    change: Float
    lines: [VacationReserveLine!]!
  }

  " where an employee's vacation balance walk starts "
  enum VacationBalanceAnchorKind {
    " a salary record with a month-end balance (the payroll engine records one) "
    RECORD
    " an opening balance (setEmployeeLeaveBalance) "
    OPENING
    " the start of work, when the salary records reach back to it "
    START
  }

  " one employee's vacation reserve at year end; days are full working days "
  type VacationReserveLine {
    " vacation-reserve:<owner>:<year>:<employee> "
    id: ID!
    " the employee's business id "
    employeeId: UUID!
    employee: LtdFinancialEntity
    " where the balance walk starts; null when no balance is known "
    anchorKind: VacationBalanceAnchorKind
    " YYYY-MM of the anchor: the balance is the one at the end of this month (for START, the start month, from 0) "
    anchorMonth: String
    " the balance at the anchor "
    anchorDays: Float
    " salary records walked after the anchor "
    monthsWalked: Int!
    " days accrued after the anchor "
    accrued: Float!
    " days taken after the anchor "
    taken: Float!
    " days redeemed (paid out) after the anchor "
    redeemed: Float!
    " the year-end balance; null when it cannot be known "
    days: Float
    " work days a week, from the employment terms (5 when none): sets the daily wage divisor and an hourly worker's hours a day "
    workDaysPerWeek: Int!
    " the month (YYYY-MM) of the salary record the daily wage is checked against: December of the year, or while the year is running the latest month with one, which makes the line an estimate; null when there is no such record "
    wageMonth: String
    " a full-time day's wage: the regular monthly pay over the job share and the working days, or for an hourly worker the higher of the 3-month and 12-month average hourly pay times a full day "
    dailyWage: Float
    " how the daily wage was calculated "
    dailyWageBasis: String
    " days × daily wage, before employer costs; null when it cannot be calculated "
    vacationPay: Float
    " the employer's costs on vacation pay, in percent: 0 unless the business includes them, then its flat rate or the employee's own from the December salary record (Bituach Leumi, pension, severance under section 14, training fund) "
    employerCostRate: Float
    " how the employer cost rate was set "
    employerCostBasis: String
    " vacation pay × the employer cost rate "
    employerCosts: Float
    " the provision: vacation pay plus employer costs, never below 0; null when it cannot be calculated "
    amount: Float
    " what stops the line from being calculated "
    problems: [String!]!
    " what needs a look but does not stop it "
    warnings: [String!]!
  }
`;
