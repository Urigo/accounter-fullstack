import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " All pension funds that salary records can reference as pensionFundId. No pagination. "
    allPensionFunds: [PensionFund!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " All training funds (Hebrew: קרן השתלמות) that salary records can reference as trainingFundId. No pagination. "
    allTrainingFunds: [TrainingFund!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " a pension or training fund that receives payroll contributions "
  interface Fund {
    " the fund's business (financial entity) id "
    id: UUID!
    name: String!
  }

  " a pension fund "
  type PensionFund implements Fund {
    " the fund's business (financial entity) id; use it as pensionFundId "
    id: UUID!
    name: String!
  }

  " a training fund (Hebrew: קרן השתלמות) "
  type TrainingFund implements Fund {
    " the fund's business (financial entity) id; use it as trainingFundId "
    id: UUID!
    name: String!
  }
`;
