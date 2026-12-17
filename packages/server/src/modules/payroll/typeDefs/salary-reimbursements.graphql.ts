import { gql } from 'graphql-modules';

export default gql`
  extend type Mutation {
    " Record that a salary charge's transfer to an employee also refunded an expense the employee paid for the business (Hebrew: החזר הוצאות), booked on another charge. amount defaults to what that charge still owes the employee. Recording it again replaces the amount. Regenerate the salary charge's ledger afterwards "
    reimburseExpenseWithSalary(
      salaryChargeId: UUID!
      employeeId: UUID!
      reimbursedChargeId: UUID!
      amount: Float
    ): Charge! @requiresAuth @requiresRole(role: "business_owner") @agent
    " Remove a refund recorded on a salary charge. Regenerate the salary charge's ledger afterwards "
    removeSalaryReimbursement(id: UUID!): Charge!
      @requiresAuth
      @requiresRole(role: "business_owner")
      @agent(destructive: true)
  }

  " an expense an employee paid for the business, refunded with a salary on top of the net salary "
  type SalaryReimbursement {
    id: UUID!
    employee: LtdFinancialEntity!
    " the charge of the expense "
    reimbursedCharge: Charge!
    " the refund, in the local currency "
    amount: FinancialAmount!
  }

  " a charge that still owes an employee for an expense they paid, which a salary may refund " # eslint-disable-next-line @graphql-eslint/strict-id-in-types -- a value of SalaryCharge
  type SalaryReimbursementSuggestion {
    employee: LtdFinancialEntity!
    charge: Charge!
    " what the charge still owes the employee: its ledger's credits to the employee, less refunds recorded on salary charges "
    owed: FinancialAmount!
  }

  extend type SalaryCharge {
    " the expenses this charge's transfers refunded to employees, on top of their net salaries "
    reimbursements: [SalaryReimbursement!]!
    " the employees' expenses still owed to them by other charges, that this charge may have refunded: only expenses from the 12 months before the salary's month, of employees the charge paid more than their net. An older expense can still be refunded with reimburseExpenseWithSalary "
    reimbursementSuggestions: [SalaryReimbursementSuggestion!]!
  }
`;
