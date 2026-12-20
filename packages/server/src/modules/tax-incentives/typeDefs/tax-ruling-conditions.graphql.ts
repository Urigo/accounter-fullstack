import { gql } from 'graphql-modules';

// The `@requiresAnyRole` role lists below must match TAX_INCENTIVES_ROLES
// (helpers/owner.helper.ts).
export default gql`
  extend type Mutation {
    " Adds a condition of the tax ruling to one of the owner's tax incentive regimes (a threshold the corporate tax ruling compliance report checks). Fails with NOT_FOUND when the owner has no regime with that ID "
    insertTaxRulingCondition(
      " the company; the request's active business when omitted. An explicit one must be the active business "
      ownerId: UUID
      " the regime's ID, from AdminBusiness.taxIncentiveRegimes "
      regimeId: UUID!
      " the condition's fields "
      input: TaxRulingConditionInput!
    ): TaxRulingCondition!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Replaces every field of a tax ruling condition (a full replace: send it complete). Fails with NOT_FOUND when the owner has no condition with that ID "
    updateTaxRulingCondition(
      " the company; the request's active business when omitted. An explicit one must be the active business "
      ownerId: UUID
      " the condition's ID, from TaxIncentiveRegime.rulingConditions "
      id: UUID!
      " the condition's fields, all of them "
      input: TaxRulingConditionInput!
    ): TaxRulingCondition!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Deletes a tax ruling condition. Returns true; fails with NOT_FOUND when the owner has no condition with that ID. When a year has no condition left, the compliance report falls back to the default conditions "
    deleteTaxRulingCondition(
      " the company; the request's active business when omitted. An explicit one must be the active business "
      ownerId: UUID
      " the condition's ID "
      id: UUID!
    ): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
    " Sets the development area of a business (a subcontractor), overriding the one derived from its city and the published development area A list. A note saying why is required. Used by the local subcontracting condition of the tax ruling "
    setBusinessDevelopmentArea(
      " the company; the request's active business when omitted. An explicit one must be the active business "
      ownerId: UUID
      " the business (the subcontractor) "
      businessId: UUID!
      " AREA_A or OTHER; DISTRIBUTED is refused "
      area: DevelopmentArea!
      " why: the address or document that shows the area, at most 1000 characters "
      note: String!
    ): BusinessDevelopmentArea!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Removes the development area set on a business, so it is derived from its city again. Returns whether there was one "
    clearBusinessDevelopmentArea(
      " the company; the request's active business when omitted. An explicit one must be the active business "
      ownerId: UUID
      " the business (the subcontractor) "
      businessId: UUID!
    ): Boolean! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"]) @agent
  }

  extend type TaxIncentiveRegime {
    " The conditions of the tax ruling of this regime, which the corporate tax ruling compliance report checks for the years they cover. Empty when none is set: the report then uses the default conditions "
    rulingConditions: [TaxRulingCondition!]!
  }

  " What a condition of the tax ruling measures "
  enum TaxRulingConditionKind {
    " R&D expenses as a share of total income "
    RND_SHARE_OF_INCOME
    " development subcontracted in Israel (the local development tax category) as a share of R&D expenses "
    LOCAL_SUBCONTRACTING_SHARE_OF_RND
    " development subcontracted abroad (the foreign development tax category) as a share of R&D expenses "
    FOREIGN_SUBCONTRACTING_SHARE_OF_RND
  }

  " How the ratio is compared with the threshold "
  enum TaxRulingConditionDirection {
    " the ratio must be at least the threshold "
    AT_LEAST
    " the ratio must stay below the threshold "
    UNDER
  }

  " A condition of a tax ruling: a ratio, a direction and a threshold, for some tax years "
  type TaxRulingCondition {
    id: UUID!
    " the regime the condition belongs to "
    regimeId: UUID!
    kind: TaxRulingConditionKind!
    direction: TaxRulingConditionDirection!
    " the threshold in percent: 7 is 7% "
    thresholdPercent: Float!
    " first tax year, inclusive; null means from the regime's first year "
    fromYear: Int
    " last tax year, inclusive; null means to the regime's last year "
    toYear: Int
    " local subcontracting only: subcontractors in development area A are left out of the base, as in the usual wording of the ruling (in Israel, outside development area A) "
    excludeAreaA: Boolean!
  }

  " The fields of a tax ruling condition a user edits "
  input TaxRulingConditionInput {
    kind: TaxRulingConditionKind!
    direction: TaxRulingConditionDirection!
    " the threshold in percent, 0 to 100: 7 is 7% "
    thresholdPercent: Float!
    " first tax year, inclusive; empty means from the regime's first year. Within the regime's years "
    fromYear: Int
    " last tax year, inclusive; empty means to the regime's last year. Within the regime's years and not before fromYear "
    toYear: Int
    " local subcontracting only: leave subcontractors in development area A out of the base. Default true "
    excludeAreaA: Boolean
  }

  " A development area a person set on a business "
  type BusinessDevelopmentArea {
    id: UUID!
    businessId: UUID!
    " AREA_A or OTHER "
    area: DevelopmentArea!
    " why the area was set "
    note: String!
    " who set it: the user's email (or user ID); null when no user did "
    setBy: String
    " when it was set "
    setAt: DateTime!
  }
`;
