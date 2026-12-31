import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The caller's own payroll in the current business: their worker record, payslips of finalized runs and month inputs. Null when the caller's login is not linked to a worker. For any member, an employee included "
    myPayroll: MyPayroll @requiresAuth
  }

  extend type Mutation {
    " Enter the caller's own vacation, sick and reserve-duty days for a month (YYYY-MM) and submit them for the owner's approval. Zeros report that the caller had no days off. Allowed until the month's payroll is finalized; submitting again replaces the days and needs approval again, unless they are the days that the owner approved already "
    submitMyMonthInputs(
      month: String!
      vacationDays: Float!
      sickDays: Float!
      reserveDays: Float
      note: String
    ): PayrollMonthInputs! @requiresAuth
    " Log the caller's own vacation, sick or reserve-duty days, one date or a range (a range skips the weekend days of the caller's work week; Israeli holidays are not skipped). Logging a date again replaces it. The month's totals are added up from its logged days and go to the owner for approval. Allowed until the month is paid, up to twelve months ahead "
    logMyLeaveDays(
      from: TimelessDate!
      to: TimelessDate
      kind: PayrollLeaveKind!
      " 1 for a whole day, 0.5 for a half day "
      portion: Float
      note: String
    ): [PayrollLeaveDay!]! @requiresAuth
    " Remove one of the caller's logged days, by id; the month's totals are added up again. Allowed until the month is paid "
    removeMyLeaveDay(id: UUID!): Boolean! @requiresAuth
    " Give the caller's own consent to receive payslips digitally (Wage Protection regulations, 2017) "
    giveMyPayslipConsent: Worker! @requiresAuth
  }

  " the caller's own payroll "
  type MyPayroll {
    worker: Worker!
    " payslips of finalized runs, newest first "
    payslips: [Payslip!]!
    " month inputs of the last twelve months, newest first "
    monthInputs: [PayrollMonthInputs!]!
    " the month days can be entered for, YYYY-MM: last month while it is neither finalized nor paid through salary records, otherwise this month "
    openMonth: String!
    " days the caller logged, from the open month on, oldest first "
    leaveDays: [PayrollLeaveDay!]!
  }

  " kind of a logged day "
  enum PayrollLeaveKind {
    VACATION
    SICK
    RESERVE
  }

  " a day an employee logged as vacation, sick or reserve duty "
  type PayrollLeaveDay {
    id: UUID!
    date: TimelessDate!
    kind: PayrollLeaveKind!
    " 1 for a whole day, 0.5 for a half day "
    portion: Float!
    note: String
  }
`;
