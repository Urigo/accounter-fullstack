import { gql } from 'graphql-modules';

// The `@requiresAnyRole` role lists below must match TAX_INCENTIVES_ROLES
// (helpers/owner.helper.ts), which also gates an explicit `ownerId` by the caller's role in that
// business.
export default gql`
  extend type Query {
    " What the owner's tax incentive regimes say about a tax year: active regimes, whether form 901a is required and the form 1214 defaults. Derived from the stored regimes on each call. To list all the regimes of a business, whatever the year, read AdminBusiness.taxIncentiveRegimes "
    taxIncentivesForYear(
      " the company; the request's active business when omitted. An explicit one must be within your read scope, with you as its owner or accountant "
      ownerId: UUID
      " the tax year. Not validated: a year no regime covers gives no active regimes "
      year: Int!
    ): TaxIncentivesForYear! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Adds a tax incentive regime to the owner (the active business when no ownerId is given). Rows of the same regime cannot overlap in years "
    insertTaxIncentiveRegime(
      " the company; the request's active business when omitted. An explicit one must be the active business, otherwise the call is refused: switch the active business first "
      ownerId: UUID
      " the regime's fields "
      input: TaxIncentiveRegimeInput!
    ): TaxIncentiveRegime!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Replaces every editable field of one of the owner's tax incentive regimes. It is a full replace, not a patch: an optional field left out of the input is cleared, so send the regime complete. Fails with NOT_FOUND when the owner has no regime with that ID, and when the new years overlap another row of the same regime "
    updateTaxIncentiveRegime(
      " the company; the request's active business when omitted. An explicit one must be the active business, otherwise the call is refused: switch the active business first "
      ownerId: UUID
      " the regime's ID, from AdminBusiness.taxIncentiveRegimes or taxIncentivesForYear "
      id: UUID!
      " the regime's fields, all of them "
      input: TaxIncentiveRegimeInput!
    ): TaxIncentiveRegime!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Deletes one of the owner's tax incentive regimes. Returns true; fails with NOT_FOUND when the owner has no regime with that ID. The form 901a requirement and the form 1214 defaults derived from the regime go with it "
    deleteTaxIncentiveRegime(
      " the company; the request's active business when omitted. An explicit one must be the active business, otherwise the call is refused: switch the active business first "
      ownerId: UUID
      " the regime's ID "
      id: UUID!
    ): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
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
    " Distributed enterprise (מפעל מבוזר): sites in development area A and elsewhere. Its area A share is set in areaAShare "
    DISTRIBUTED
  }

  " Form 973 Part A field 3: was an approval received for the enterprise "
  enum TaxIncentiveApprovalStatus {
    " An approval was received (כן) "
    RECEIVED
    " An approval was requested (הוגשה בקשה) "
    REQUESTED
    " No approval (לא) "
    NONE
  }

  " Form 973 Part A field 3: who granted the approval "
  enum TaxIncentiveApprovalAuthority {
    " Tax Authority (רשות המסים) "
    TAX_AUTHORITY
    " Investment Authority (הרשות להשקעות) "
    INVESTMENT_AUTHORITY
    " Innovation Authority (הרשות לחדשנות) "
    INNOVATION_AUTHORITY
    " Managers' approval (אישור מנהלים) "
    MANAGERS_APPROVAL
  }

  " A tax incentive regime a business holds over a range of tax years "
  type TaxIncentiveRegime {
    id: UUID!
    " The business that holds the regime "
    ownerId: UUID!
    " Which regime of the law it is "
    regime: TaxIncentiveRegimeType!
    " Industrial enterprise: with a preferred or special preferred regime, it files annual form 901a "
    isIndustrial: Boolean!
    " The development area the enterprise is located in, when recorded; it affects the statutory tax rate "
    developmentArea: DevelopmentArea
    " Percent (0-100) of the income attributed to development area A; set exactly when developmentArea is DISTRIBUTED "
    areaAShare: Float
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
    " Form 973 field 3: whether an approval was received, requested or none; null when not recorded "
    approvalStatus: TaxIncentiveApprovalStatus
    " Who granted the received approval; only with approvalStatus RECEIVED "
    approvalAuthority: TaxIncentiveApprovalAuthority
    " Date of the received approval; only with approvalStatus RECEIVED "
    approvalDate: TimelessDate
  }

  " The fields of a tax incentive regime a user edits "
  input TaxIncentiveRegimeInput {
    " Which regime of the law it is "
    regime: TaxIncentiveRegimeType!
    " Whether the enterprise is industrial: with a preferred or special preferred regime, it files annual form 901a "
    isIndustrial: Boolean!
    " The development area the enterprise is located in "
    developmentArea: DevelopmentArea
    " Percent (0-100) of the income attributed to development area A. Required when developmentArea is DISTRIBUTED, and rejected otherwise "
    areaAShare: Float
    " First tax year, inclusive; 1959 to 2100 "
    fromYear: Int!
    " Last tax year, inclusive; leave empty for a regime still in force. Not before fromYear "
    toYear: Int
    " Year the enterprise elected to join the regime (שנת הבחירה); for a benefited enterprise it must be within the regime's years "
    electionYear: Int
    " Date form 908 was filed (YYYY-MM-DD) "
    form908FiledOn: TimelessDate
    " Date of the notice about the enterprise (YYYY-MM-DD), form 1214 fields 851-852 "
    noticeDate: TimelessDate
    " Reference of the tax ruling or approval certificate, at most 500 characters; trimmed, empty means not set "
    taxRulingReference: String
    " Whether an approval was received, requested or none; leave empty when not recorded "
    approvalStatus: TaxIncentiveApprovalStatus
    " Who granted the approval. Only accepted with approvalStatus RECEIVED "
    approvalAuthority: TaxIncentiveApprovalAuthority
    " Date of the approval. Only accepted with approvalStatus RECEIVED "
    approvalDate: TimelessDate
  }

  " The approval of an enterprise as form 973 field 3 reports it "
  type TaxIncentiveApproval {
    " The approval status; null while it is open: the best recorded status is REQUESTED or NONE and another active form 973 regime is not recorded, so it may hold an approval "
    status: TaxIncentiveApprovalStatus
    authority: TaxIncentiveApprovalAuthority
    date: TimelessDate
  }

  " What an owner's regimes say about one tax year "
  type TaxIncentivesForYear {
    id: ID!
    " The business the regimes belong to "
    ownerId: UUID!
    " The tax year asked for "
    year: Int!
    " The regimes in force that year: fromYear is not after it and toYear is empty or not before it "
    activeRegimes: [TaxIncentiveRegime!]!
    " An industrial preferred or special preferred enterprise is active: annual form 901a is due "
    requiresForm901a: Boolean!
    " Annual form 973 is due: a preferred, special preferred, preferred technology or special preferred technology enterprise is active "
    requiresForm973: Boolean!
    " A preferred technology or special preferred technology enterprise is active "
    technologyEnterprise: Boolean!
    " The earliest first year of the form 973 regimes that started on or before the year (the Part E baseline); null when there is none "
    firstBenefitYear: Int
    " Development area of the active regimes: the first one recorded among them; null when none records one "
    developmentArea: DevelopmentArea
    " Area A share (percent) of the active regime the development area is read from; set only for a DISTRIBUTED area "
    areaAShare: Float
    " The approval form 973 field 3 reports: RECEIVED wins over REQUESTED, which wins over NONE, among the active form 973 regimes that record one (its status is null when the winner is not RECEIVED and another active regime is not recorded); null when none is recorded "
    approval: TaxIncentiveApproval
    " Default of form 1214 field 849: any regime is active "
    claimsCapitalInvestmentLawBenefits: Boolean!
    " Default of form 1214 field 850 (item 9א, preferred or technological enterprise): a preferred, special preferred, preferred technology or special preferred technology regime is active "
    preferredEnterprise: Boolean!
    " Default of form 1214 field 852: the notice date of the active benefited enterprise, when it is not before the start of the year "
    beneficiaryEnterpriseNoticeDate: TimelessDate
    " Default of form 1214 code 018 (company type): 2 when a regime is active, 5 or 6 for an approved or benefited enterprise in its last or second-to-last benefit year "
    companyTypeCode018: Int
    " Default of form 1214 code 102 (benefit type): 1 benefited, 2 election year of a benefited enterprise, 4 preferred, 5 technological, 6 preferred and technological "
    benefitTypeCode102: Int
    " The lowest statutory corporate tax rate (percent) among the active regimes; null when none has one. To confirm with the accountant "
    statutoryTaxRate: Float
    " The distinct statutory corporate tax rates (percent) of the active regimes, ascending. A DISTRIBUTED regime contributes both its area A rate and its other-area rate "
    statutoryTaxRates: [Float!]!
  }
`;
