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

  extend type Mutation {
    " Set the registration numbers of a pension or training fund. The uniform pension file (Hebrew: ממשק אחיד) of a payroll run identifies the fund by them, and is not produced without them "
    updateFundRegistration(fundId: UUID!, input: FundRegistrationInput!): Fund!
      @requiresAuth
      @requiresRole(role: "business_owner")
      @agent
  }

  " the public registration numbers of a fund, as payroll and pension reports print them "
  input FundRegistrationInput {
    " the fund's approval number at the Capital Market Authority (Hebrew: מספר אישור, קוד אוצר), up to 15 digits "
    authorityCode: String!
    " the number of the company that manages the fund (Hebrew: ח.פ.), 9 digits "
    managingCompanyNumber: String!
  }

  " a pension or training fund that receives payroll contributions "
  interface Fund {
    " the fund's business (financial entity) id "
    id: UUID!
    name: String!
    " the fund's approval number at the Capital Market Authority (Hebrew: מספר אישור, קוד אוצר) "
    authorityCode: String
    " the number of the company that manages the fund (Hebrew: ח.פ.) "
    managingCompanyNumber: String
  }

  " a pension fund "
  type PensionFund implements Fund {
    " the fund's business (financial entity) id; use it as pensionFundId "
    id: UUID!
    name: String!
    " the fund's approval number at the Capital Market Authority (Hebrew: מספר אישור, קוד אוצר) "
    authorityCode: String
    " the number of the company that manages the fund (Hebrew: ח.פ.) "
    managingCompanyNumber: String
  }

  " a training fund (Hebrew: קרן השתלמות) "
  type TrainingFund implements Fund {
    " the fund's business (financial entity) id; use it as trainingFundId "
    id: UUID!
    name: String!
    " the fund's approval number at the Capital Market Authority (Hebrew: מספר אישור, קוד אוצר) "
    authorityCode: String
    " the number of the company that manages the fund (Hebrew: ח.פ.) "
    managingCompanyNumber: String
  }
`;
