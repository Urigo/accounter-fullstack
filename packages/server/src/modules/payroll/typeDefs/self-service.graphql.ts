import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The caller's own payroll in the current business: their worker record, payslips of finalized runs and month inputs. Null when the caller's login is not linked to a worker. For any member, an employee included "
    myPayroll: MyPayroll @requiresAuth
  }

  extend type Mutation {
    " Enter the caller's own vacation, sick and reserve-duty days for a month (YYYY-MM) and submit them for the owner's approval. Allowed until the month's payroll is finalized; submitting again replaces the days and needs approval again "
    submitMyMonthInputs(
      month: String!
      vacationDays: Float!
      sickDays: Float!
      reserveDays: Float
      note: String
    ): PayrollMonthInputs! @requiresAuth
    " Give the caller's own consent to receive payslips digitally (Wage Protection regulations, 2017) "
    giveMyPayslipConsent: Worker! @requiresAuth
  }

  " the caller's own payroll " # eslint-disable-next-line @graphql-eslint/strict-id-in-types -- a view of Worker
  type MyPayroll {
    worker: Worker!
    " payslips of finalized runs, newest first "
    payslips: [Payslip!]!
    " month inputs of the last twelve months, newest first "
    monthInputs: [PayrollMonthInputs!]!
    " the latest month whose payroll is not finalized yet, YYYY-MM: the month days can be entered for "
    openMonth: String!
  }
`;
