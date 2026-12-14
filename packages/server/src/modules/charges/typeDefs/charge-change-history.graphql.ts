import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " the recorded changes to one charge's own fields (type, description, tax category, VAT and documents flags, accountant status), newest first, including its deletion. Works for a charge that was deleted or merged away, which Charge.changeHistory cannot reach. Empty when nothing was recorded "
    chargeChangeHistory(chargeId: UUID!): [ChargeFieldChange!]!
  }

  extend interface Charge {
    " who changed this charge's own fields (type, description, tax category, VAT and documents flags, accountant status), from what to what and when, newest first: the change history or audit log of the charge. Recorded from December 2026; empty when nothing changed since. Changes to its transactions, documents and tags are not included "
    changeHistory: [ChargeFieldChange!]!
  }

  extend type CommonCharge {
    changeHistory: [ChargeFieldChange!]!
  }

  extend type FinancialCharge {
    changeHistory: [ChargeFieldChange!]!
  }

  extend type ConversionCharge {
    changeHistory: [ChargeFieldChange!]!
  }

  extend type SalaryCharge {
    changeHistory: [ChargeFieldChange!]!
  }

  extend type InternalTransferCharge {
    changeHistory: [ChargeFieldChange!]!
  }

  extend type DividendCharge {
    changeHistory: [ChargeFieldChange!]!
  }

  extend type BusinessTripCharge {
    changeHistory: [ChargeFieldChange!]!
  }

  extend type MonthlyVatCharge {
    changeHistory: [ChargeFieldChange!]!
  }

  extend type BankDepositCharge {
    changeHistory: [ChargeFieldChange!]!
  }

  extend type ForeignSecuritiesCharge {
    changeHistory: [ChargeFieldChange!]!
  }

  extend type CreditcardBankCharge {
    changeHistory: [ChargeFieldChange!]!
  }

  " One recorded change to one of a charge's own fields, or the charge's deletion "
  type ChargeFieldChange {
    id: ID!
    " the changed charge "
    chargeId: UUID!
    " which field changed "
    field: ChargeChangedField!
    " the value before the change, as text: an enum value (COMMON, APPROVED), a tax category id, true or false. Null when it was not set. For DELETED, the type the charge had "
    oldValue: String
    " the value after the change, as text, in the same form as oldValue. Null when it was cleared, and for DELETED "
    newValue: String
    " when the change was made "
    changedAt: DateTime!
    " the id of the user who made the change (the id of BusinessUser). Null for an API key, such as a scraper, or a change made outside the app "
    userId: UUID
    " how the change was made: by a signed-in user (the web app), by an AI agent, with an API key, by the server itself, or directly in the database "
    source: ChargeChangeSource!
    " the agent client that made the change (the X-Agent-Client header), when source is AGENT "
    agentClient: String
    " the id of the request that made the change, as on the server's log lines. Changes made by the same request share it "
    requestId: String
  }

  " A field of a charge whose changes are recorded "
  enum ChargeChangedField {
    " the charge type (ChargeType) "
    TYPE
    " the charge's own description "
    USER_DESCRIPTION
    " the charge's tax category id "
    TAX_CATEGORY
    " the accountant review status (AccountantStatus), including the automatic APPROVED to PENDING step "
    ACCOUNTANT_STATUS
    " the optionalVAT flag "
    OPTIONAL_VAT
    " the optionalDocuments flag "
    OPTIONAL_DOCUMENTS
    " the property flag "
    IS_PROPERTY
    " the isInvoicePaymentDifferentCurrency flag "
    INVOICE_PAYMENT_CURRENCY_DIFF
    " the charge was deleted, for instance merged into another charge "
    DELETED
  }

  " How a recorded charge change was made "
  enum ChargeChangeSource {
    " a signed-in user, from the web app or another client without an agent header "
    USER
    " an AI agent acting for a signed-in user (the request carried X-Agent-Client) "
    AGENT
    " an API key, such as the scraper "
    API_KEY
    " the server on its own behalf, such as the email ingestion gateway "
    SYSTEM
    " outside the server, directly in the database "
    DATABASE
  }
`;
