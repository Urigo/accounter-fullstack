import { gql } from 'graphql-modules';

export default gql`
  extend type Mutation {
    addDeelContract(
      contractId: ID!
      contractStartDate: TimelessDate!
      contractorId: UUID!
      contractorName: String!
      businessId: UUID!
    ): Boolean! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    fetchDeelDocuments: [Charge!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @deprecated(reason: "Use runManualAutomations")
    "Stores the billing type Deel gives each recorded Deel invoice issued since issuedFrom, recording no new invoice. Returns the charges whose Deel bookings change, to regenerate"
    backfillDeelBillingTypes(issuedFrom: TimelessDate!): [Charge!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }
`;
