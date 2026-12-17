import { gql } from 'graphql-modules';

export default gql`
  extend type Mutation {
    " Register a Deel contract locally, so that Deel invoices for it can be matched to the business of the worker. Stores the mapping only: nothing is sent to Deel. Returns true. "
    addDeelContract(
      " id of the contract in Deel "
      contractId: ID!
      " first day of the contract "
      contractStartDate: TimelessDate!
      " id of the contractor in Deel "
      contractorId: UUID!
      " name of the contractor as it appears in Deel "
      contractorName: String!
      " id of the local business that stands for this worker "
      businessId: UUID!
    ): Boolean! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Pull new invoices and payments from Deel, record them and attach them to charges, creating charges where needed and deleting charges left empty (a charge with discussions of its own is kept). Returns the charges that got invoice records or document changes. Use runManualAutomations, which also reports booking issues. "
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
