import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Charges that look like the given one: the same owner's charges with the same single main counterparty, or with exactly the same set of counterparties. Newest first, not paginated, and the given charge itself can be among them. Use it to copy tags or a description from, or to, comparable charges; the optional arguments narrow the result to the charges that still need them. "
    similarCharges(
      " The charge to compare with. An unknown id is an error "
      chargeId: UUID!
      " true: only charges that have no tags. Default false "
      withMissingTags: Boolean
      " true: only charges that have no description. Default false "
      withMissingDescription: Boolean
      " Tag ids (UUIDs, typed String). Leaves out the charges whose tag set is exactly this one "
      tagsDifferentThan: [String!]
      " Leaves out the charges whose description is exactly this text; charges with no description stay "
      descriptionDifferentThan: String
    ): [Charge!]! @requiresAuth
    " Charges of one owner whose single main counterparty is the given business, newest first, not paginated. Use it to review or bulk-edit the tags and description of everything booked against a counterparty. For a general list by counterparty use allCharges with filters.byBusinesses. "
    similarChargesByBusiness(
      " The counterparty business "
      businessId: UUID!
      " The owner business whose charges are searched. Omitted: the request's primary business. It must be in the read scope "
      ownerId: UUID
      " Tag ids (UUIDs, typed String). Leaves out the charges whose tag set is exactly this one "
      tagsDifferentThan: [String!]
      " Leaves out the charges whose description is exactly this text; charges with no description stay "
      descriptionDifferentThan: String
    ): [Charge!]! @requiresAuth
  }

  extend interface Charge {
    " suggested description and tags for a charge that lacks tags or a description, taken from its counterparty's suggestion data or from built-in rules. Null when the charge has both, or when nothing can be suggested "
    missingInfoSuggestions: ChargeSuggestions
    " a counterparty for the charge's transactions that have none. Fees are left out, unless the charge holds only fees: then it is for the fee transactions. Null when there are none, or when the per-transaction suggestions do not agree on one business "
    counterpartySuggestion: ChargeCounterpartySuggestion
    " a quick fix for a charge whose transactions are all bank fees (a fee charged and refunded, a lone fee): book it as a COMMON charge on the general fees tax category, which needs no counterparty, documents or VAT. Null unless the charge has transactions, every one of them a fee, and either has no stored type and does not already carry the general fees tax category, or is stored as FINANCIAL, a type meant for charges with no bank transactions "
    generalFeesSuggestion: ChargeGeneralFeesSuggestion
  }

  extend type CommonCharge {
    missingInfoSuggestions: ChargeSuggestions
    counterpartySuggestion: ChargeCounterpartySuggestion
    generalFeesSuggestion: ChargeGeneralFeesSuggestion
  }

  extend type FinancialCharge {
    missingInfoSuggestions: ChargeSuggestions
    counterpartySuggestion: ChargeCounterpartySuggestion
    generalFeesSuggestion: ChargeGeneralFeesSuggestion
  }

  extend type ConversionCharge {
    missingInfoSuggestions: ChargeSuggestions
    counterpartySuggestion: ChargeCounterpartySuggestion
    generalFeesSuggestion: ChargeGeneralFeesSuggestion
  }

  extend type SalaryCharge {
    missingInfoSuggestions: ChargeSuggestions
    counterpartySuggestion: ChargeCounterpartySuggestion
    generalFeesSuggestion: ChargeGeneralFeesSuggestion
  }

  extend type InternalTransferCharge {
    missingInfoSuggestions: ChargeSuggestions
    counterpartySuggestion: ChargeCounterpartySuggestion
    generalFeesSuggestion: ChargeGeneralFeesSuggestion
  }

  extend type DividendCharge {
    missingInfoSuggestions: ChargeSuggestions
    counterpartySuggestion: ChargeCounterpartySuggestion
    generalFeesSuggestion: ChargeGeneralFeesSuggestion
  }

  extend type BusinessTripCharge {
    missingInfoSuggestions: ChargeSuggestions
    counterpartySuggestion: ChargeCounterpartySuggestion
    generalFeesSuggestion: ChargeGeneralFeesSuggestion
  }

  extend type MonthlyVatCharge {
    missingInfoSuggestions: ChargeSuggestions
    counterpartySuggestion: ChargeCounterpartySuggestion
    generalFeesSuggestion: ChargeGeneralFeesSuggestion
  }

  extend type BankDepositCharge {
    missingInfoSuggestions: ChargeSuggestions
    counterpartySuggestion: ChargeCounterpartySuggestion
    generalFeesSuggestion: ChargeGeneralFeesSuggestion
  }

  extend type ForeignSecuritiesCharge {
    missingInfoSuggestions: ChargeSuggestions
    counterpartySuggestion: ChargeCounterpartySuggestion
    generalFeesSuggestion: ChargeGeneralFeesSuggestion
  }

  extend type CreditcardBankCharge {
    missingInfoSuggestions: ChargeSuggestions
    counterpartySuggestion: ChargeCounterpartySuggestion
    generalFeesSuggestion: ChargeGeneralFeesSuggestion
  }

  " a counterparty suggested for the transactions of a charge that have none "
  type ChargeCounterpartySuggestion {
    " the suggested counterparty. Apply it with updateTransactions on transactionIds "
    counterparty: FinancialEntity!
    " the charge's transactions without a counterparty, which the suggestion is for "
    transactionIds: [UUID!]!
  }

  " Booking suggested for a charge made only of fee transactions. Nothing is applied: write it with updateCharge (type COMMON, defaultTaxCategoryID set to taxCategory.id), then call regenerateLedgerRecords "
  type ChargeGeneralFeesSuggestion {
    " the general fees tax category of the admin context "
    taxCategory: TaxCategory!
  }

  " Suggested values for a charge that lacks tags or a description. Nothing is applied: write them with updateCharge "
  type ChargeSuggestions {
    " suggested user description "
    description: String
    " suggested tags "
    tags: [Tag!]!
  }
`;
