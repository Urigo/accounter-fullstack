import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Employees of an employer, for payroll. Each id is the employee's business id, which is what salary records (employeeId) and business trip attendees refer to. No pagination. "
    employeesByEmployerId(
      " business id of the employing business, normally the current business itself "
      employerId: UUID!
    ): [Employee!]! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " an employee on the payroll of a business "
  type Employee {
    " the employee's business (financial entity) id "
    id: UUID!
    " first and last name "
    name: String!
  }
`;
