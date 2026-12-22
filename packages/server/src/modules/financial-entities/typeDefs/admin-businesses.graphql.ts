import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Tax-authority registration details of one of your own (admin) businesses: VAT number, registration date, tax advances, withholding tax and social security ids. id is the business id. Errors when the business has no admin record. For the accounting configuration of the business (default tax categories, ledger lock) use adminContext. "
    adminBusiness(id: UUID!): AdminBusiness! @requiresAuth
    " Registration details of every admin business the caller can see: the businesses whose books are kept here, as opposed to their counterparties. Not paginated. "
    allAdminBusinesses: [AdminBusiness!]! @requiresAuth
  }
  extend type Mutation {
    " Not implemented: always fails with an error. "
    createAdminBusiness(input: CreateAdminBusinessInput!): AdminBusiness!
      @requiresAuth
      @requiresRole(role: "business_owner")

    " Update the tax-authority registration details of an admin business: registration date, tax advances ids and rates, withholding tax ids, social security employer ids, the tax representative and the venture capital investment year of Form 973 field 4 (vcInvestmentYear: null clears it). Omitted fields keep their value; each list passed replaces the stored list. fields.name and fields.governmentId are ignored: change those with updateBusiness. Returns the admin business after the update. "
    updateAdminBusiness(
      " id of the admin business, which is its business id "
      businessId: UUID!
      fields: UpdateAdminBusinessInput!
    ): AdminBusiness! @requiresAuth @requiresRole(role: "business_owner")

    " Not implemented: always fails with an error. "
    deleteAdminBusiness(businessId: UUID!): Boolean!
      @requiresAuth
      @requiresRole(role: "business_owner")
  }

  " One of your own businesses (a business whose books are kept here) with its tax-authority registration details. Its id is the business id. "
  type AdminBusiness {
    id: UUID!
    name: String!
    " VAT registration number of the business. Errors when the business has none "
    governmentId: String!
    " The date the business started. The same date as AdminContext.dateEstablished. Errors when it is not set "
    registrationDate: TimelessDate!
    " The same business as a directory entry, with contact details and flags "
    business: LtdFinancialEntity!
    " Tax advances ids, one per year "
    taxAdvancesAnnualIds: [AnnualId!]!
    " Tax advances rates, each recorded with its date "
    taxAdvancesRates: [TaxAdvancesRate!]!
    " Company tax id of the business; null when not set "
    withholdingTaxCompanyId: String
    " Withholding tax ids, one per year "
    withholdingTaxAnnualIds: [AnnualId!]!
    " Social security deductions id, derived as the company tax id followed by 00; null when the company tax id is not set "
    socialSecurityDeductionsId: String
    " Social security employer ids, one per year "
    socialSecurityEmployerIds: [AnnualId!]!
    " Tax Authority Representation Info: the tax assessing office (משרד פקיד השומה), free text "
    taxAssessingOffice: String
    " Name of the CPA representing the business before the Tax Authority "
    taxRepresentativeName: String
    " Licence number (מ.ר.) of the CPA representing the business "
    taxRepresentativeLicense: String
    " The year of the venture capital investment of form 973 field 4 (at least NIS 8M, activity unchanged since); null when none is recorded "
    vcInvestmentYear: Int
    " Company details for form 1214: fax number, as typed "
    fax: String
    " Company details for form 1214: the line of business (תיאור העיסוק) "
    occupationDescription: String
    " Company details for form 1214: mailing address, when it differs from the business address "
    mailingAddress: String
    " Company details for form 1214: where the books are kept, when it differs from the business address "
    booksAddress: String
    " Industry code (מספר ענף, 4 digits) of the form 6111 header "
    industryCode: String
    " Business type (סוג עסק) of the form 6111 header "
    businessType: BusinessType
    " Reporting method (שיטת דיווח) of the form 6111 header; accrual when not set "
    reportingMethod: ReportingMethod
    " Accounting method (שיטת חשבונאות) of the form 6111 header; double-entry when not set "
    accountingMethod: AccountingMethod
    " Accounting system (הנהלת חשבונות) of the form 6111 header; computerized when not set "
    accountingSystem: AccountingSystem
  }

  " Represents an annual identifier for tax purposes. "
  type AnnualId {
    " The tax year the identifier applies to "
    year: Int!
    " The identifier used for that year "
    id: String!
  }

  " Represents the tax advance rate for a specific date. "
  type TaxAdvancesRate {
    date: TimelessDate!
    " Rate as a fraction between 0 and 1 "
    rate: Float!
  }

  " Input type for creating a new admin business. Unused: createAdminBusiness is not implemented. "
  input CreateAdminBusinessInput {
    businessId: UUID!
    registrationDate: TimelessDate!
    companyTaxId: String!
    taxAdvancesAnnualId: String
    taxAdvancesRate: Float
    withholdingTaxAnnualId: String
    socialSecurityEmployerId: String
  }

  " Input type for updating admin business details. Omitted fields keep their stored value. "
  input UpdateAdminBusinessInput {
    " Ignored by updateAdminBusiness; rename the business with updateBusiness "
    name: String
    " Ignored by updateAdminBusiness; set the VAT number with updateBusiness "
    governmentId: String
    " Date the business was registered "
    registrationDate: TimelessDate
    " Tax advances ids per year; replaces the whole stored list "
    taxAdvancesAnnualIds: [AnnualIdInput!]
    " Tax advances rates; replaces the whole stored list "
    taxAdvancesRates: [TaxAdvancesRateInput!]
    " Company tax id of the business "
    withholdingTaxCompanyId: String
    " Withholding tax ids per year; replaces the whole stored list "
    withholdingTaxAnnualIds: [AnnualIdInput!]
    " Social security employer ids per year; replaces the whole stored list "
    socialSecurityEmployerIds: [AnnualIdInput!]
    " Tax Authority Representation Info: the tax assessing office (משרד פקיד השומה). Omit to keep, null or empty to clear "
    taxAssessingOffice: String
    " Name of the CPA representing the business. Omit to keep, null or empty to clear "
    taxRepresentativeName: String
    " Licence number (מ.ר.) of the CPA representing the business. Omit to keep, null or empty to clear "
    taxRepresentativeLicense: String
    " The year of the venture capital investment of form 973 field 4 (1900 to 2100). Omit to keep, null to clear "
    vcInvestmentYear: Int
    " Company fax number (form 1214). Omit to keep, null or empty to clear "
    fax: String
    " The line of business (תיאור העיסוק, form 1214). Omit to keep, null or empty to clear "
    occupationDescription: String
    " Mailing address (form 1214), when it differs from the business address. Omit to keep, null or empty to clear "
    mailingAddress: String
    " Where the books are kept (form 1214), when it differs from the business address. Omit to keep, null or empty to clear "
    booksAddress: String
    " Industry code (מספר ענף) of the form 6111 header, 4 digits. Omit to keep, null or empty to clear "
    industryCode: String
    " Business type (סוג עסק) of the form 6111 header. Omit to keep, null to clear "
    businessType: BusinessType
    " Reporting method (שיטת דיווח) of the form 6111 header. Omit to keep, null to clear "
    reportingMethod: ReportingMethod
    " Accounting method (שיטת חשבונאות) of the form 6111 header. Omit to keep, null to clear "
    accountingMethod: AccountingMethod
    " Accounting system (הנהלת חשבונות) of the form 6111 header. Omit to keep, null to clear "
    accountingSystem: AccountingSystem
  }

  " Input type representing an annual identifier for tax purposes. "
  input AnnualIdInput {
    " The tax year the identifier applies to, 2000 to 2100 "
    year: Int!
    " The identifier used for that year "
    id: String!
  }

  " Input type representing the tax advance rate for a specific date. "
  input TaxAdvancesRateInput {
    date: TimelessDate!
    " Rate as a fraction between 0 and 1 "
    rate: Float!
  }

  extend type LtdFinancialEntity {
    " Tax-authority registration details when the business is one of your own (admin) businesses; null for counterparties "
    adminInfo: AdminBusiness
    " whether the business is one of the admin/owner managed businesses (has a businesses_admin record) "
    isAdmin: Boolean!
  }
`;
