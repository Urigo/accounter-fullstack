import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " One bank deposit (a term deposit held at a bank) by id, with its balance and timeline. Errors with Deposit not found when it does not exist or is not visible to the caller. "
    deposit(id: UUID!): BankDeposit! @requiresAuth
    " Every bank deposit, open and closed. Not paginated and in no particular order; filter on isOpen for the open ones. "
    allDeposits: [BankDeposit!]! @requiresAuth
  }

  extend type Mutation {
    " Create an empty bank deposit with a name, currency and open date. The accountId argument is ignored: the deposit takes its bank account from the first charge assigned to it. Then attach charges with assignChargeToDeposit, or use createDepositFromCharge to do both in one call. "
    createDeposit(
      name: String!
      " currency the deposit is held in "
      currency: Currency!
      " day the deposit was opened "
      openDate: TimelessDate!
      " ignored "
      accountId: UUID
    ): BankDeposit! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"]) @agent
    " Rename a bank deposit or change its open and close dates. Setting closeDate closes the deposit and passing it as null reopens it; currency and bank account cannot be changed here. Errors with Deposit not found for an unknown id. Returns the deposit after the update. "
    updateDeposit(
      id: UUID!
      " new name; omit or pass null to keep the current one "
      name: String
      " omit to keep; null clears the open date "
      openDate: TimelessDate
      " omit to keep; a date closes the deposit; null clears it and reopens the deposit "
      closeDate: TimelessDate
    ): BankDeposit! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"]) @agent
  }

  " A term deposit held at a bank. Its movements are the bank transactions of the charges assigned to it "
  type BankDeposit {
    id: ID!
    name: String!
    " currency the deposit is held in; the local currency when none is stored "
    currency: Currency
    " the bank account the deposit is held in; null until a charge with transactions is assigned "
    account: FinancialAccount
    " day the deposit was opened "
    openDate: TimelessDate
    " day the deposit was closed; null while it is open "
    closeDate: TimelessDate
    " true while no close date is set "
    isOpen: Boolean!
  }
`;
