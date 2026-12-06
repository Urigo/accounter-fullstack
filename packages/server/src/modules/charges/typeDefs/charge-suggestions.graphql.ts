import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " get similar charges "
    similarCharges(
      chargeId: UUID!
      withMissingTags: Boolean
      withMissingDescription: Boolean
      tagsDifferentThan: [String!]
      descriptionDifferentThan: String
    ): [Charge!]! @requiresAuth
    similarChargesByBusiness(
      businessId: UUID!
      ownerId: UUID
      tagsDifferentThan: [String!]
      descriptionDifferentThan: String
    ): [Charge!]! @requiresAuth
  }

  extend interface Charge {
    " missing info suggestions data "
    missingInfoSuggestions: ChargeSuggestions
    " a counterparty for the charge's transactions that have none, when one can be suggested "
    counterpartySuggestion: ChargeCounterpartySuggestion
  }

  extend type CommonCharge {
    missingInfoSuggestions: ChargeSuggestions
    counterpartySuggestion: ChargeCounterpartySuggestion
  }

  extend type FinancialCharge {
    missingInfoSuggestions: ChargeSuggestions
    counterpartySuggestion: ChargeCounterpartySuggestion
  }

  extend type ConversionCharge {
    missingInfoSuggestions: ChargeSuggestions
    counterpartySuggestion: ChargeCounterpartySuggestion
  }

  extend type SalaryCharge {
    missingInfoSuggestions: ChargeSuggestions
    counterpartySuggestion: ChargeCounterpartySuggestion
  }

  extend type InternalTransferCharge {
    missingInfoSuggestions: ChargeSuggestions
    counterpartySuggestion: ChargeCounterpartySuggestion
  }

  extend type DividendCharge {
    missingInfoSuggestions: ChargeSuggestions
    counterpartySuggestion: ChargeCounterpartySuggestion
  }

  extend type BusinessTripCharge {
    missingInfoSuggestions: ChargeSuggestions
    counterpartySuggestion: ChargeCounterpartySuggestion
  }

  extend type MonthlyVatCharge {
    missingInfoSuggestions: ChargeSuggestions
    counterpartySuggestion: ChargeCounterpartySuggestion
  }

  extend type BankDepositCharge {
    missingInfoSuggestions: ChargeSuggestions
    counterpartySuggestion: ChargeCounterpartySuggestion
  }

  extend type ForeignSecuritiesCharge {
    missingInfoSuggestions: ChargeSuggestions
    counterpartySuggestion: ChargeCounterpartySuggestion
  }

  extend type CreditcardBankCharge {
    missingInfoSuggestions: ChargeSuggestions
    counterpartySuggestion: ChargeCounterpartySuggestion
  }

  " a counterparty suggested for the transactions of a charge that have none "
  type ChargeCounterpartySuggestion {
    counterparty: FinancialEntity!
    " the charge's transactions without a counterparty, which the suggestion is for "
    transactionIds: [UUID!]!
  }

  " represent charge suggestions for missing info "
  type ChargeSuggestions {
    description: String
    tags: [Tag!]!
  }
`;
