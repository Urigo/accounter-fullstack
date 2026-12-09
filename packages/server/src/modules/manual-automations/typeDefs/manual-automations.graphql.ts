import { gql } from 'graphql-modules';

export default gql`
  extend type Mutation {
    " run all manual automation steps in order. Select its events with @stream to get every change as it happens "
    runManualAutomations: ManualAutomationsRun! @requiresAuth @requiresRole(role: "business_owner")
    " stop offering this bank address for the business in later runs; a different address from the bank is still offered "
    ignoreBusinessAddressSuggestion(
      businessId: UUID!
      address: BusinessAddressDetailsInput!
    ): Boolean! @requiresAuth @requiresRole(role: "business_owner")
  }

  " an address as a business has it or as a transfer order gives it "
  input BusinessAddressDetailsInput {
    address: String
    city: String
    zipCode: String
    " three-letter country code "
    country: String
  }

  " result of a manual automations run (@stream is not allowed on root mutation fields, hence the wrapper) "
  type ManualAutomationsRun {
    " step statuses and changes, in the order they happened "
    events: [ManualAutomationEvent!]!
  }

  " a single manual automations run event: either a step status change or one change made by a step "
  union ManualAutomationEvent =
    | ManualAutomationStepStatus
    | ForeignFeeTransactionFlagged
    | ChargesMergedByReference
    | CreditcardDebitDateFilled
    | CreditcardStatementsLinked
    | DeelChargeSynced
    | TransferOrderCounterpartyAssigned
    | BusinessDetailsFilledFromTransferOrder
    | BusinessDetailsOverrideProposed

  " manual automation steps, in execution order "
  enum ManualAutomationStep {
    FLAG_FOREIGN_FEES
    MERGE_CHARGES_BY_REFERENCE
    " merge each charge that holds only a SWIFT fee into the charge of its transfer "
    MERGE_SWIFT_CHARGES
    " link bank transfer orders to their transactions, and give each transaction without a counterparty the business its beneficiary is "
    ASSIGN_TRANSFER_ORDER_COUNTERPARTIES
    " merge the charges of the invoices a bank transfer names in its reference or payment details into the charge of the transfer, when they add up to the amount sent "
    MERGE_TRANSFER_ORDER_DOCUMENTS
    " fill the empty address and placeholder country of counterparty businesses from the transfer orders that paid them, and propose the bank's details where the business has different ones "
    FILL_BUSINESS_DETAILS_FROM_TRANSFER_ORDERS
    FILL_CREDITCARD_DEBIT_DATES
    LINK_CREDITCARD_STATEMENTS
    FETCH_DEEL_DOCUMENTS
    " merge each charge that holds a Deel payment receipt with the charge of the bank transfer that paid it "
    MERGE_DEEL_PAYMENT_CHARGES
  }

  " manual automation step state "
  enum ManualAutomationStepState {
    RUNNING
    SUCCEEDED
    " the step finished, but some of its items failed (see errors) "
    COMPLETED_WITH_ERRORS
    FAILED
    " not executed, because a previous step failed "
    SKIPPED
    " not executed, because the integration it needs is not set up for this business "
    NOT_CONFIGURED
  }

  " status of a manual automation step. Emitted when a step starts and when it ends "
  type ManualAutomationStepStatus {
    step: ManualAutomationStep!
    state: ManualAutomationStepState!
    " number of changes made by the step, set once the step is done "
    affectedCount: Int
    errors: [String!]
  }

  " a transaction flagged as a fee by the manual automations "
  type ForeignFeeTransactionFlagged {
    transaction: Transaction!
  }

  " charges merged by the manual automations: by shared transaction reference, a SWIFT fee charge into its transfer charge, or a bank transfer charge into the Deel payment charge it paid "
  type ChargesMergedByReference {
    " the shared transaction reference, the SWIFT reference, or the Deel payment ID "
    reference: String!
    " the charge that was kept, and now holds the merged charges' data "
    baseCharge: Charge!
    " snapshot of the merged charges, taken before merge. These charges no longer exist "
    mergedCharges: [MergedChargeSnapshot!]!
  }

  " snapshot of a charge that was merged into another charge (and deleted) "
  type MergedChargeSnapshot {
    id: UUID!
    description: String
    " earliest event date of the charge's matched transactions "
    date: TimelessDate
    " total amount of the charge's matched transactions, if they share a single currency "
    amount: FinancialAmount
  }

  " a credit card transaction whose missing debit date was filled by the manual automations "
  type CreditcardDebitDateFilled {
    transaction: Transaction!
    debitDate: TimelessDate!
  }

  " a bank card debit the manual automations linked to the card statement(s) it settles "
  type CreditcardStatementsLinked {
    bankTransaction: Transaction!
    method: CreditCardStatementLinkMethod!
    statements: [CreditCardStatement!]!
    " the debit's charge, when the link changed how an approved charge is booked and re-flagged it for accountant review "
    degradedCharge: Charge
  }

  " a charge that got Deel invoices when the manual automations pulled Deel documents "
  type DeelChargeSynced {
    charge: Charge!
    " true when the charge was created by this run, false when an existing charge was updated "
    isNew: Boolean!
    " number of Deel invoices recorded on the charge by this run "
    invoiceCount: Int!
  }

  " why a transfer order beneficiary was matched to a business "
  enum TransferOrderMatchReason {
    " the saved beneficiary the transfer was sent to is set to this business "
    SAVED_BENEFICIARY
    " an earlier transfer to the same beneficiary account (IBAN) had this counterparty "
    ACCOUNT_HISTORY
    " an earlier transfer to the same saved beneficiary had this counterparty "
    SAVED_BENEFICIARY_HISTORY
    " an earlier transfer to a beneficiary of the same name had this counterparty "
    NAME_HISTORY
    " the business name is the beneficiary name "
    NAME
    " a business suggestion phrase is in the beneficiary name "
    PHRASE
  }

  " a transaction that got its counterparty from the beneficiary of its bank transfer order "
  type TransferOrderCounterpartyAssigned {
    transaction: Transaction!
    counterparty: FinancialEntity!
    " the beneficiary name on the transfer order "
    beneficiaryName: String!
    reason: TransferOrderMatchReason!
  }

  " a business whose empty address, or placeholder country, was filled from a bank transfer order that paid it "
  type BusinessDetailsFilledFromTransferOrder {
    business: FinancialEntity!
    address: String
    city: String
    zipCode: String
    country: String
  }

  " a business whose address or country differs from the latest bank transfer order that paid it. Nothing was changed: the bank's details wait for a person to confirm them "
  type BusinessDetailsOverrideProposed {
    business: FinancialEntity!
    " the business the counterparty is set up under, for the update that applies the proposal "
    ownerId: UUID!
    current: BusinessAddressDetails!
    proposed: BusinessAddressDetails!
  }

  " the address parts of a business, as the business has them or as a transfer order gives them "
  type BusinessAddressDetails {
    address: String
    city: String
    zipCode: String
    " three-letter country code "
    country: String
  }
`;
