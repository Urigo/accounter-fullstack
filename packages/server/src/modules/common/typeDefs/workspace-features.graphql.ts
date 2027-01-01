import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    """
    The optional parts of Accounter that the business uses and the caller may open: employees'
    expenses, NetSuite, and the caller's own payroll and expenses. The web app builds its menu from
    this, so a business that uses none of them sees nothing of them. It is asked for in the request
    that opens the app, and can be null so that an error here costs the menu only.
    """
    workspaceFeatures: WorkspaceFeatures @requiresAuth
  }

  """
  Which optional parts of Accounter the caller has in the business of the request
  """
  type WorkspaceFeatures {
    " the business the answer is about "
    id: UUID!
    " employees' expenses are set up in the business, and the caller keeps its books "
    employeeExpenses: Boolean!
    " a NetSuite account is connected, and the caller keeps the books "
    netSuite: Boolean!
    " the caller is an employee of the business who can send in expenses of their own "
    myExpenses: Boolean!
    " the caller is on the payroll of the business, so they have payslips of their own "
    myPayroll: Boolean!
  }
`;
