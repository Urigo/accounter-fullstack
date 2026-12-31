import { gql } from 'graphql-modules';

export default gql`
  extend type Mutation {
    " Run all manual automation steps in order, for the request's primary business: flag foreign transfer fees, merge charges that share a transaction reference, merge SWIFT fee charges into their transfer charges, merge bank transfer fee charges into their transfer charges, merge the two sides of transfers between the business's own accounts (a Payoneer withdrawal and its bank deposit), merge incoming payments into the charge of the invoice they name, fill missing credit card debit dates, pull Deel documents, and merge Deel payment charges with the bank transfers that paid them. Takes no arguments, so it cannot be limited to some steps or charges. Merged charges are deleted, and the Deel step calls the Deel API. A failed step skips the steps after it. Select its events with @stream to get every change as it happens. "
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
    | OwnTransferCounterpartySet
    | CreditcardDebitDateFilled
    | DeelChargeSynced
    | TransferOrderCounterpartyAssigned
    | BusinessDetailsFilledFromTransferOrder
    | BusinessDetailsOverrideProposed

  " manual automation steps, in execution order "
  enum ManualAutomationStep {
    " mark as a fee each foreign-currency transaction of 30 or less (in its own currency) whose bank description marks a foreign currency transfer and whose reference is shared with another transaction "
    FLAG_FOREIGN_FEES
    " merge charges whose transactions share one bank reference into a single charge "
    MERGE_CHARGES_BY_REFERENCE
    " merge each charge that holds only a SWIFT fee into the charge of its transfer "
    MERGE_SWIFT_CHARGES
    " merge each charge that holds only a Poalim ILS transfer fee (TRANS/DEP FEE) with its own reference into the charge of a same-day transfer on the same account. The transfer is picked by its kind (to another account, to another bank; voucher payments carry no such fee), from what each kind cost in the fees already matched; a day is merged only when its fees and transfers pair up one to one "
    MERGE_TRANSFER_FEE_CHARGES
    " merge the bank deposit of a Payoneer withdrawal into the withdrawal's charge (or the other way around, when only the deposit's charge has a description), and set the counterparty of both. Only when the two fit each other only and the amounts agree to the cent, the bank's fee included. Transfers that are equal in amount, dates, accounts and fees are paired in the order of their references, with one bank fee moved to each where needed, and a note of the step says so. When several transfers of one amount fit otherwise, their counterparties are set and the merge is left to a person, as an error of the step. A charge with a locked ledger record is the one kept (when the other one has a description or tags, the merge is left to a person), and transfers between two such charges are left as they are "
    MERGE_OWN_ACCOUNT_TRANSFERS
    " merge each incoming payment whose text names an invoice the business issued, of the same amount and currency, into the invoice's charge, and set the invoice's customer as its counterparty. A payment or an invoice with more than one fit is reported, not merged. A payment whose own charge has a locked ledger record is left as it is; an invoice of a locked year still takes its payment "
    MERGE_INVOICE_PAYMENTS
    " link bank transfer orders to their transactions, and give each transaction without a counterparty the business its beneficiary is "
    ASSIGN_TRANSFER_ORDER_COUNTERPARTIES
    " merge the charges of the invoices a bank transfer names in its reference or payment details into the charge of the transfer, when they add up to the amount sent "
    MERGE_TRANSFER_ORDER_DOCUMENTS
    " fill the empty address and placeholder country of counterparty businesses from the transfer orders that paid them, and propose the bank's details where the business has different ones "
    FILL_BUSINESS_DETAILS_FROM_TRANSFER_ORDERS
    " fill the missing debit date of ILS credit card transactions with the date of the card's next debit in the bank account, within 40 days after the purchase "
    FILL_CREDITCARD_DEBIT_DATES
    " put each correction of the tax withheld on a securities dividend or interest payment (the bank cancels the payment and pays it again, both posted on one day) into one charge, with the refunded and the new commission, and flag the refund as a fee. A correction once merged into the original payment's charge is moved out of it. A correction whose charges hold anything else is reported, not changed "
    MERGE_DIVIDEND_CORRECTION_CHARGES
    " pull the business's Deel invoices into charges, creating a charge where needed. Calls the Deel API "
    FETCH_DEEL_DOCUMENTS
    " merge each charge that holds a Deel payment receipt with the charge of the bank transfer that paid it "
    MERGE_DEEL_PAYMENT_CHARGES
  }

  " manual automation step state "
  enum ManualAutomationStepState {
    " the step has started "
    RUNNING
    " the step finished with no errors "
    SUCCEEDED
    " the step finished, but some of its items failed (see errors) "
    COMPLETED_WITH_ERRORS
    " the step stopped on an error (see errors); the steps after it are SKIPPED "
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
    " error messages of the step; null when there are none "
    errors: [String!]
    " notes on the step's items that need no action and are not failures, such as Deel fee invoices waiting for their receipt; null when there are none "
    notes: [String!]
  }

  " a transaction flagged as a fee by the manual automations "
  type ForeignFeeTransactionFlagged {
    " the transaction that is now marked as a fee "
    transaction: Transaction!
  }

  " charges merged by the manual automations: by shared transaction reference, a SWIFT or bank transfer fee charge into its transfer charge, a bank deposit into the withdrawal it came from, a payment into the charge of the invoice it names, or a bank transfer charge into the Deel payment charge it paid "
  type ChargesMergedByReference {
    " the shared transaction reference, the SWIFT reference, the transfer fee's own reference, the withdrawal's reference, the invoice number, or the Deel payment ID "
    reference: String!
    " the charge that was kept, and now holds the merged charges' data "
    baseCharge: Charge!
    " snapshot of the merged charges, taken before merge. These charges no longer exist "
    mergedCharges: [MergedChargeSnapshot!]!
  }

  " snapshot of a charge that was merged into another charge (and deleted) "
  type MergedChargeSnapshot {
    id: UUID!
    " the charge's user description, else the source description of one of its transactions "
    description: String
    " earliest event date of the charge's matched transactions "
    date: TimelessDate
    " total amount of the charge's matched transactions, if they share a single currency "
    amount: FinancialAmount
  }

  " a side of a transfer between the business's own accounts that got its counterparty, the business of the other account, without a merge "
  type OwnTransferCounterpartySet {
    transaction: Transaction!
    counterparty: FinancialEntity!
  }

  " a credit card transaction whose missing debit date was filled by the manual automations "
  type CreditcardDebitDateFilled {
    transaction: Transaction!
    " the debit date that was set as the transaction's debit date override "
    debitDate: TimelessDate!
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
