import { gql } from 'graphql-modules';

export default gql`
  "Supported third-party provider integrations"
  enum ProviderKey {
    "Green Invoice billing platform"
    GREEN_INVOICE
    "Deel global payroll platform"
    DEEL
    "Oracle NetSuite ERP"
    NETSUITE
  }

  "Current credential configuration status for a provider"
  type ProviderCredentialStatus {
    id: ID!
    "The provider key"
    provider: ProviderKey!
    "When the credentials were last updated"
    configuredAt: DateTime!
    "The id of the business entity that represents the provider in the books, if set"
    businessId: UUID
    "The business entity that represents the provider in the books, if set"
    business: Business
    "The id of the asset tax category prepaid credits bought from the provider are held in, if set"
    prepaidCreditsTaxCategoryId: UUID
    "The asset tax category prepaid credits bought from the provider are held in, if set"
    prepaidCreditsTaxCategory: TaxCategory
    "The id of the tax category of the provider's fees, if set"
    feesTaxCategoryId: UUID
    "The tax category of the provider's fees, which prepaid credits are bought as fees paid in advance of, if set"
    feesTaxCategory: TaxCategory
  }

  "The tax categories a provider's document sync books to. A field left out keeps its value; null clears it"
  input ProviderTaxCategoriesInput {
    "The asset tax category prepaid credits bought from the provider are held in"
    prepaidCreditsTaxCategoryId: UUID
    "The tax category of the provider's fees, which prepaid credits are bought as fees paid in advance of"
    feesTaxCategoryId: UUID
  }

  "Result returned after successfully saving provider credentials"
  type ProviderCredentialResult {
    id: ID!
    "The provider key whose credentials were saved"
    provider: ProviderKey!
    "When the credentials were saved"
    configuredAt: DateTime!
    "The business entity that represents the provider in the books, if set"
    businessId: UUID
  }

  "Result returned after successfully deleting provider credentials"
  type ProviderCredentialDeleteResult {
    id: ID!
    "The provider key whose credentials were deleted"
    provider: ProviderKey!
    "Whether the deletion succeeded"
    success: Boolean!
  }

  "Result of a set-credentials mutation — either the saved status or an error"
  union SetProviderCredentialsResult = ProviderCredentialResult | CommonError

  "Result of a delete-credentials mutation — either a confirmation or an error"
  union DeleteProviderCredentialsResult = ProviderCredentialDeleteResult | CommonError

  extend type Query {
    "The third-party providers (Green Invoice, Deel, NetSuite) the current business has credentials saved for, with the business and tax categories each is booked to. A provider without saved credentials is not listed, and the secrets themselves are never returned"
    providerCredentials: [ProviderCredentialStatus!]!
      @requiresAuth
      @requiresRole(role: "business_owner")
  }

  extend type Mutation {
    " Save the Green Invoice API key (id and secret) of the caller's business, replacing the one it had "
    setGreenInvoiceCredentials(id: String!, secret: String!): SetProviderCredentialsResult!
      @requiresAuth
      @requiresRole(role: "business_owner")
  }

  extend type Mutation {
    "Save the Deel API token, and the business representing Deel in the books (kept when omitted)"
    setDeelCredentials(apiToken: String!, businessId: UUID): SetProviderCredentialsResult!
      @requiresAuth
      @requiresRole(role: "business_owner")
    "Set the business entity that represents a connected provider in the books; null clears it"
    setProviderBusiness(provider: ProviderKey!, businessId: UUID): SetProviderCredentialsResult!
      @requiresAuth
      @requiresRole(role: "business_owner")
    "Set the tax categories a connected provider's document sync books to; a category not set is not booked"
    setProviderTaxCategories(
      provider: ProviderKey!
      taxCategories: ProviderTaxCategoriesInput!
    ): SetProviderCredentialsResult! @requiresAuth @requiresRole(role: "business_owner")
  }

  extend type Mutation {
    "Connect an Oracle NetSuite account with OAuth 2.0 client credentials: the account ID, the client ID of the integration record, the certificate ID NetSuite assigned to the uploaded certificate, and the PEM private key the certificate was made from. The key is stored encrypted and never returned"
    setNetSuiteCredentials(
      "The NetSuite account ID, e.g. 1234567 or 1234567_SB1 for a sandbox"
      accountId: String!
      "The client ID (consumer key) of the integration record"
      clientId: String!
      "The certificate ID shown under OAuth 2.0 Client Credentials Setup"
      certificateId: String!
      "The PEM private key matching the uploaded certificate"
      privateKey: String!
    ): SetProviderCredentialsResult! @requiresAuth @requiresRole(role: "business_owner")
  }

  extend type Mutation {
    " Delete the caller's stored credentials for a provider, disconnecting it "
    deleteProviderCredentials(provider: ProviderKey!): DeleteProviderCredentialsResult!
      @requiresAuth
      @requiresRole(role: "business_owner")
  }
`;
