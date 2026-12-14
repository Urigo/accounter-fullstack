import { gql } from 'graphql-modules';

// The `@requiresAnyRole` role lists below must match TAX_INCENTIVES_ROLES
// (helpers/owner.helper.ts), which also gates an explicit `ownerId` by the caller's role in that
// business.
export default gql`
  extend type Mutation {
    " Adds a benefited intangible asset (a patent, software, a plant breeders' right or other know-how that a technological enterprise's benefited income comes from) to the owner (the active business when no ownerId is given). Form 973 Parts C and D are built from these assets. Several assets may overlap in time "
    insertBenefitedIntangibleAsset(
      " the company; the request's active business when omitted. An explicit one must be the active business, otherwise the call is refused: switch the active business first "
      ownerId: UUID
      " the asset's fields "
      input: BenefitedIntangibleAssetInput!
    ): BenefitedIntangibleAsset!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Replaces every editable field of one of the owner's benefited intangible assets. It is a full replace, not a patch: an optional field left out of the input is cleared, so send the asset complete. Fails with NOT_FOUND when the owner has no asset with that ID "
    updateBenefitedIntangibleAsset(
      " the company; the request's active business when omitted. An explicit one must be the active business, otherwise the call is refused: switch the active business first "
      ownerId: UUID
      " the asset's ID, from AdminBusiness.benefitedIntangibleAssets "
      id: UUID!
      " the asset's fields, all of them "
      input: BenefitedIntangibleAssetInput!
    ): BenefitedIntangibleAsset!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Deletes one of the owner's benefited intangible assets. Returns true; fails with NOT_FOUND when the owner has no asset with that ID. Form 973 Part C and the R&D opening balance of Part D that were built from the asset go with it "
    deleteBenefitedIntangibleAsset(
      " the company; the request's active business when omitted. An explicit one must be the active business, otherwise the call is refused: switch the active business first "
      ownerId: UUID
      " the asset's ID "
      id: UUID!
    ): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
  }

  extend type AdminBusiness {
    " The benefited intangible assets of a technological enterprise (form 973 Parts C and D), by first year. Empty for a caller whose role in the business is not business_owner or accountant "
    benefitedIntangibleAssets: [BenefitedIntangibleAsset!]!
  }

  " What kind of benefited intangible asset it is: the four boxes of form 973 Part C "
  enum BenefitedIntangibleAssetKind {
    " A right under the Patents Law (זכות לפי חוק הפטנטים) "
    PATENT
    " Computer software protected by copyright (תוכנת מחשב), the common case "
    SOFTWARE
    " A right under the Plant Breeders' Rights Law (זכות לפי חוק זכות מטפחים) "
    PLANT_BREEDERS_RIGHT
    " Other know-how (ידע אחר): Innovation Authority approved know-how, or rights under other laws designated by order "
    OTHER_KNOWHOW
  }

  " A benefited intangible asset of a technological enterprise: where its benefited income comes from. It is the enterprise's benefited asset in the tax years from fromYear to toYear "
  type BenefitedIntangibleAsset {
    id: UUID!
    " The business that holds the asset "
    ownerId: UUID!
    " Which box of form 973 Part C the asset ticks "
    kind: BenefitedIntangibleAssetKind!
    " The asset, product or product group, as written in its box of form 973 Part C "
    description: String!
    " When development of the asset started: form 973 Part D adds up the R&D expenses from this date "
    developmentStartDate: TimelessDate!
    " First tax year the asset is the enterprise's benefited asset, inclusive "
    fromYear: Int!
    " Last tax year the asset is the enterprise's benefited asset, inclusive; null when still in force "
    toYear: Int
    " The product group (regulation 5 election) the asset belongs to: assets with the same label (compared trimmed and without regard to case) are treated as one asset. Null when the enterprise made no such election "
    productGroup: String
    " Opening balance of form 973 Part D, in NIS, per asset: the qualifying R&D spent on this asset alone before the books start, up to and including openingAsOfYear. When several assets share the same pre-books R&D, enter it on one asset only. Part D sums the openings of assets under one productGroup. 0 when there is none "
    openingQualifyingRd: Float!
    " Opening balance of form 973 Part D, in NIS, per asset: the total R&D spent on this asset alone before the books start, up to and including openingAsOfYear. Not below openingQualifyingRd. When several assets share the same pre-books R&D, enter it on one asset only. 0 when there is none "
    openingTotalRd: Float!
    " The opening balance covers R&D up to and including this tax year; Part D adds the books' R&D of the later years (company-wide, from the year after the latest openingAsOfYear of the assets pooled under one productGroup). Never before the year developmentStartDate falls in. Null when there is no opening balance "
    openingAsOfYear: Int
  }

  " The fields of a benefited intangible asset a user edits "
  input BenefitedIntangibleAssetInput {
    " Which box of form 973 Part C the asset ticks "
    kind: BenefitedIntangibleAssetKind!
    " The asset, product or product group, as it should be written in its box of form 973 Part C; at most 1000 characters, trimmed, not empty "
    description: String!
    " When development of the asset started (YYYY-MM-DD) "
    developmentStartDate: TimelessDate!
    " First tax year the asset is the enterprise's benefited asset, inclusive; 1959 to 2100 "
    fromYear: Int!
    " Last tax year the asset is the enterprise's benefited asset, inclusive; leave empty for an asset still in force. Not before fromYear "
    toYear: Int
    " The product group (regulation 5 election) the asset belongs to; at most 200 characters, trimmed, empty means no election. Assets with the same label are treated as one asset "
    productGroup: String
    " Opening balance of Part D in NIS, per asset: the qualifying R&D spent on this asset alone before the books start, up to and including openingAsOfYear. When several assets share the same pre-books R&D, enter it on one asset only. Not negative, not above openingTotalRd, at most 9999999999999.99; empty means 0 "
    openingQualifyingRd: Float
    " Opening balance of Part D in NIS, per asset: the total R&D spent on this asset alone before the books start, up to and including openingAsOfYear. Not negative, at most 9999999999999.99; empty means 0 "
    openingTotalRd: Float
    " The tax year the opening balance is as of: the R&D counted is up to and including it. Required when an opening amount is above 0, and not before the year of developmentStartDate; empty otherwise "
    openingAsOfYear: Int
  }
`;
