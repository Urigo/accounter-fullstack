import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Every active client contract (billing agreement) the caller can see. Not paginated and in no particular order. Use contractsByFilters to include inactive contracts or to narrow by client. "
    allOpenContracts: [Contract!]! @requiresAuth
    " All contracts of one client, active and inactive. Empty when the client has none. "
    contractsByClient(" id of the client, which is its business id " clientId: UUID!): [Contract!]!
      @requiresAuth
    " All contracts owned by one of your (admin) businesses, active and inactive. "
    contractsByAdmin(" id of the owning (admin) business " adminId: UUID!): [Contract!]!
      @requiresAuth
    " One contract by id, despite the plural name. Errors with Contract not found when it does not exist or is not visible to the caller. "
    contractsById(id: UUID!): Contract! @requiresAuth
    " search contracts by owning (admin) business, client, contract id and active state "
    contractsByFilters(
      " omit to list every contract the caller can see; results are sorted by start date, newest first "
      filters: ContractsFilters
    ): [Contract!]! @requiresAuth
  }

  extend type Mutation {
    " Update a client contract: term, amount, billing cycle, document type, product, plan, purchase orders, remarks or active state. Omitted or null fields keep their value; list remarks or msCloud in clearFields to empty them. Product and plan cannot be cleared; purchaseOrders replaces the whole list. Set isActive to false to retire a contract without deleting it. "
    updateContract(contractId: UUID!, input: UpdateContractInput!): Contract!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Permanently delete a client contract. Returns true, also when no contract has this id. To keep the record, set isActive to false with updateContract instead. "
    deleteContract(id: UUID!): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
    " Record a client contract (billing agreement) owned by the caller's business: the term, the amount per billing cycle and the type of document to issue for it. For a renewal, input.deactivateContracts marks earlier contracts inactive, together with the insert or not at all. Returns the new contract. "
    createContract(input: CreateContractInput!): Contract!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
  }

  " filters for contracts search "
  input ContractsFilters {
    " only contracts owned by any of these (admin) businesses "
    ownerIds: [UUID!]
    " only contracts with any of these clients, given as the business id of each client (a client has no id of its own) "
    clientIds: [UUID!]
    " only these specific contracts "
    contractIds: [UUID!]
    " restrict to active (true) or inactive (false) contracts. omit for both "
    isActive: Boolean
  }

  " A billing agreement with a client: the term, the amount per billing cycle and the document issued for it. Monthly contracts feed the periodical document drafts "
  type Contract {
    id: UUID!
    " the (admin) business owning the contract "
    ownerId: UUID!
    " the client the contract is with; client.id is the business id of the client, the same value as client.originalBusiness.id. That id is what ContractsFilters.clientIds and contractsByClient take "
    client: Client!
    " purchase order numbers of the contract; the last one is printed in the remarks of documents drafted from it "
    purchaseOrders: [String!]!
    " first day of the contract term "
    startDate: TimelessDate!
    " last day of the contract term "
    endDate: TimelessDate!
    " free text carried into the remarks of documents drafted from the contract "
    remarks: String
    " the price billed per billing cycle, in the contract's currency "
    amount: FinancialAmount!
    " type of document (invoice, proforma and so on) issued for each billing of this contract "
    documentType: DocumentType!
    " how often the contract is billed "
    billingCycle: BillingCycle!
    " a stored flag, not derived from the dates: set by createContract and changed only by updateContract or by deactivateContracts of a later createContract. A contract past its endDate stays active, and a monthly one keeps feeding the periodical document drafts, until it is retired that way. An unset flag reads as false "
    isActive: Boolean!
    " the product sold under the contract; named in the description of its documents "
    product: Product
    " the subscription plan sold under the contract; named in the description of its documents "
    plan: SubscriptionPlan
    " MS Cloud link of the contract (a URL); informational only "
    msCloud: URL
    " number of operations per month the contract includes "
    operationsLimit: BigInt!
    " what a year of the contract is worth, in its currency: the amount of an annual contract, twelve times that of a monthly one "
    annualValue: FinancialAmount!
    " why no document can be drafted from the contract; null when one can. Drafting several contracts at once fails when any of them has a blocker "
    issueBlocker: ContractIssueBlocker
  }

  " what stops a document from being drafted from a contract "
  enum ContractIssueBlocker {
    " the client has no Green Invoice id "
    CLIENT_NOT_IN_GREEN_INVOICE
    " the contract names no product "
    MISSING_PRODUCT
    " the contract names no subscription plan "
    MISSING_PLAN
  }

  " the optional fields of a contract that updateContract can empty "
  enum ContractClearableField {
    REMARKS
    MS_CLOUD
  }

  " contract billing cycle "
  enum BillingCycle {
    " billed every month; included in the monthly periodical document drafts while active "
    MONTHLY
    " billed once a year; its documents are described by the contract's start and end dates "
    ANNUAL
  }

  " contract products "
  enum Product {
    HIVE
    STELLATE
  }

  " contract subscription plans "
  enum SubscriptionPlan {
    ENTERPRISE
    PRO
  }

  " input for creating a new contract "
  input CreateContractInput {
    " id of the client, which is its business id "
    clientId: UUID!
    " purchase order numbers; pass an empty list when there are none "
    purchaseOrders: [String!]!
    " first day of the contract term "
    startDate: TimelessDate!
    " last day of the contract term "
    endDate: TimelessDate!
    " free text carried into the remarks of documents drafted from the contract "
    remarks: String
    " the price billed per billing cycle and its currency "
    amount: FinancialAmountInput!
    " type of document issued for each billing of this contract "
    documentType: DocumentType!
    " how often the contract is billed "
    billingCycle: BillingCycle!
    " the product sold. Drafting documents from a contract that lacks a product or a plan fails "
    product: Product
    " the subscription plan sold. Drafting documents from a contract that lacks a product or a plan fails "
    plan: SubscriptionPlan
    " MS Cloud link of the contract (a URL); informational only "
    msCloud: URL
    " false records the contract as already retired "
    isActive: Boolean!
    " number of operations per month the contract includes, as a full count. Omitted means 0 "
    operationsLimit: BigInt
    " ids of existing contracts to mark inactive before this one is created, as when renewing "
    deactivateContracts: [UUID!]
  }

  " input for updating a contract. Omitted or null fields keep their stored value "
  input UpdateContractInput {
    " move the contract to this client (its business id) "
    clientId: UUID
    " replaces the whole list of purchase order numbers "
    purchaseOrders: [String!]
    " first day of the contract term "
    startDate: TimelessDate
    " last day of the contract term "
    endDate: TimelessDate
    " free text carried into the remarks of documents drafted from the contract "
    remarks: String
    " the price billed per billing cycle and its currency; both are replaced together "
    amount: FinancialAmountInput
    " type of document issued for each billing of this contract "
    documentType: DocumentType
    " how often the contract is billed "
    billingCycle: BillingCycle
    " the product sold under the contract "
    product: Product
    " the subscription plan sold under the contract "
    plan: SubscriptionPlan
    " MS Cloud link of the contract (a URL); informational only "
    msCloud: URL
    " false retires the contract, true reactivates it "
    isActive: Boolean
    " number of operations per month the contract includes, as a full count "
    operationsLimit: BigInt
    " fields to empty, whatever value the input gives them "
    clearFields: [ContractClearableField!]
  }
`;
