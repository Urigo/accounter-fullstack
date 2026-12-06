import { gql } from 'graphql-modules';

// The `@requiresAnyRole` role lists below must match TAX_INCENTIVES_ROLES
// (helpers/owner.helper.ts), which also gates an explicit `ownerId` by the caller's role in that
// business.
export default gql`
  extend type Query {
    " What the owner's tax incentive regimes say about a tax year: active regimes, whether form 901a is required and the form 1214 defaults "
    taxIncentivesForYear(ownerId: UUID, year: Int!): TaxIncentivesForYear!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Adds a tax incentive regime to the owner (the active business when no ownerId is given). Rows of the same regime cannot overlap in years "
    insertTaxIncentiveRegime(ownerId: UUID, input: TaxIncentiveRegimeInput!): TaxIncentiveRegime!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Replaces every editable field of one of the owner's tax incentive regimes "
    updateTaxIncentiveRegime(
      ownerId: UUID
      id: UUID!
      input: TaxIncentiveRegimeInput!
    ): TaxIncentiveRegime! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Deletes one of the owner's tax incentive regimes "
    deleteTaxIncentiveRegime(ownerId: UUID, id: UUID!): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type AdminBusiness {
    " The tax incentive regimes (Law for the Encouragement of Capital Investments) the business holds, by first year. Empty for a caller whose role in the business is not business_owner or accountant "
    taxIncentiveRegimes: [TaxIncentiveRegime!]!
  }

  " A regime of the Law for the Encouragement of Capital Investments, 1959 "
  enum TaxIncentiveRegimeType {
    " Approved enterprise (מפעל מאושר), legacy "
    APPROVED_ENTERPRISE
    " Benefited enterprise (מפעל מוטב), legacy "
    BENEFITED_ENTERPRISE
    " Preferred enterprise (מפעל מועדף), 2011 amendment "
    PREFERRED_ENTERPRISE
    " Special preferred enterprise (מפעל מועדף מיוחד), 2011 amendment (Amendment 68) "
    SPECIAL_PREFERRED_ENTERPRISE
    " Preferred technology enterprise (מפעל טכנולוגי מועדף), 2017 amendment "
    PREFERRED_TECHNOLOGY_ENTERPRISE
    " Special preferred technology enterprise (מפעל טכנולוגי מועדף מיוחד), 2017 amendment "
    SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE
  }

  " Development area an enterprise is located in "
  enum DevelopmentArea {
    " Development area A "
    AREA_A
    " Any other area "
    OTHER
  }

  " A tax incentive regime a business holds over a range of tax years "
  type TaxIncentiveRegime {
    id: UUID!
    ownerId: UUID!
    regime: TaxIncentiveRegimeType!
    " Industrial enterprise: with a preferred or special preferred regime, it files annual form 901a "
    isIndustrial: Boolean!
    developmentArea: DevelopmentArea
    " First tax year the regime applies to, inclusive "
    fromYear: Int!
    " Last tax year the regime applies to, inclusive; null when still in force "
    toYear: Int
    " Year the enterprise elected to join the regime (שנת הבחירה) "
    electionYear: Int
    " Date form 908 was filed "
    form908FiledOn: TimelessDate
    " Date of the notice about the enterprise (form 1214 fields 851-852) "
    noticeDate: TimelessDate
    " Reference of the tax ruling or approval certificate "
    taxRulingReference: String
  }

  " The fields of a tax incentive regime a user edits "
  input TaxIncentiveRegimeInput {
    regime: TaxIncentiveRegimeType!
    isIndustrial: Boolean!
    developmentArea: DevelopmentArea
    " First tax year, inclusive "
    fromYear: Int!
    " Last tax year, inclusive; leave empty for a regime still in force "
    toYear: Int
    electionYear: Int
    form908FiledOn: TimelessDate
    noticeDate: TimelessDate
    taxRulingReference: String
  }

  " What an owner's regimes say about one tax year "
  type TaxIncentivesForYear {
    id: ID!
    ownerId: UUID!
    year: Int!
    " The regimes in force that year "
    activeRegimes: [TaxIncentiveRegime!]!
    " An industrial preferred or special preferred enterprise is active: annual form 901a is due "
    requiresForm901a: Boolean!
    " Development area of the active regimes "
    developmentArea: DevelopmentArea
    " Default of form 1214 field 849: any regime is active "
    claimsCapitalInvestmentLawBenefits: Boolean!
    " Default of form 1214 field 850: a preferred or special preferred regime is active "
    preferredEnterprise: Boolean!
    " Default of form 1214 field 852: the notice date of the active benefited enterprise, when it is not before the start of the year "
    beneficiaryEnterpriseNoticeDate: TimelessDate
    " Default of form 1214 code 018 (company type): 2 when a regime is active, 5 or 6 for an approved or benefited enterprise in its last or second-to-last benefit year "
    companyTypeCode018: Int
    " Default of form 1214 code 102 (benefit type): 1 benefited, 2 election year of a benefited enterprise, 4 preferred, 5 technological, 6 preferred and technological "
    benefitTypeCode102: Int
    " The lowest statutory corporate tax rate (percent) among the active regimes; null when none has one. To confirm with the accountant "
    statutoryTaxRate: Float
    " The distinct statutory corporate tax rates (percent) of the active regimes, ascending "
    statutoryTaxRates: [Float!]!
  }
`;
