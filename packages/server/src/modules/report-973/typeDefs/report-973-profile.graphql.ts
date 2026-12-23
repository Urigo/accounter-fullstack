import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The owner's form 973 profile for a tax year: what the books cannot supply. Empty defaults when nothing is stored yet "
    report973Profile(ownerId: UUID, year: Int!): Report973Profile!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Updates the owner's form 973 profile for a tax year. Each block of the input is optional: an omitted block is kept, a provided block replaces the stored one, and null clears it. Requires the owner to be the active business "
    updateReport973Profile(
      ownerId: UUID
      year: Int!
      input: Report973ProfileInput!
    ): Report973Profile! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " The user-entered data of the annual notice of a technological / preferred enterprise (form 973) of an owner and tax year "
  type Report973Profile {
    id: ID!
    ownerId: UUID!
    year: Int!
    " Group revenue (field 6) and the group employees and salaries of Part E; null when none is stored "
    groupFigures: Report973GroupFigures
    " This year's own Part E baseline figures; null when none is stored for this year. See effectivePartEBaseline for the figures in force "
    partEBaseline: Report973PartEBaseline
    " The Part E baseline in force for this year: the baseline of the latest profile up to this year that has one. A year without its own baseline inherits the latest earlier one, and saving a baseline on a later year supersedes it from then on. Null when no profile up to this year has one "
    effectivePartEBaseline: Report973EffectivePartEBaseline
    " Field 5: the competitive-enterprise answers; null when none is stored "
    competitiveEnterprise: Report973CompetitiveEnterprise
    " Field 7: regulation 10 (the transitional provision of tax years up to 2021); null when none is stored "
    regulation10: Report973Regulation10
    " The signer of the declaration; null when none is stored "
    declaration: Report973Declaration
    " Part F attributions of a technological enterprise (rows 36 and 37), this year's own: they are not inherited from earlier years. Null when none is stored "
    partFInputs: Report973PartFInputs
    " Values typed over computed cells of the form, in the order they were saved "
    cellOverrides: [Report973CellOverride!]!
    " When the profile was last saved; null when nothing is stored yet "
    updatedAt: DateTime
  }

  " Group-level figures of the tax year; unset members are null "
  type Report973GroupFigures {
    " Group revenue in NIS billions (field 6); 10 or more makes a special preferred technological enterprise "
    groupRevenueBillions: Float
    " Employees of the whole group, in Israel and abroad (Part E row 32) "
    groupEmployees: Float
    " Employer-cost salaries of the whole group (Part E row 34) "
    groupSalaries: Float
  }

  " The Part E baseline: the two-year average before the first benefit year, a fixed fact stored per year. The Israel members override a value computed from the books; the group members are always inputs "
  type Report973PartEBaseline {
    israelEmployees: Float
    groupEmployees: Float
    israelSalaries: Float
    groupSalaries: Float
  }

  " The Part E baseline in force for a year, with the year of the profile that supplied it "
  type Report973EffectivePartEBaseline {
    values: Report973PartEBaseline!
    " The year of the profile the values come from: the requested year or an earlier one "
    sourceYear: Int!
  }

  " Field 5, competitive enterprise. The two answers are independent here; the field is a choice, so the report raises an issue when both are ticked "
  type Report973CompetitiveEnterprise {
    " An indirect competitive enterprise (section 18A(c)(2)) "
    indirect: Boolean
    " Replaces the direct answer derived from the form 901א competitiveness tests; null keeps the derived answer "
    directOverride: Boolean
  }

  " Field 7, regulation 10 "
  type Report973Regulation10 {
    applied: Boolean
  }

  " The signer of the declaration (הצהרה) "
  type Report973Declaration {
    signerName: String
    signerRole: String
    signedOn: TimelessDate
  }

  " Income attributed to production and to marketing intangibles of a technological enterprise (PTE / SPTE). They reduce the income that Part F row 35 takes the nexus ratio of. Annual amounts of this year's profile, in NIS "
  type Report973PartFInputs {
    " Part F row 36: direct production costs plus 10%, or a transfer-pricing figure (regulation 6(a)). Never derived from the cost of sales; none by default "
    productionAttribution: Float
    " Part F row 37, corporate-tax column: a transfer-pricing figure (regulation 6(c)); none by default "
    marketingAttribution: Float
  }

  " A value typed over a computed cell. Exactly one of the two values is set "
  type Report973CellOverride {
    " The form cell, validated by the report against the form layout "
    cellId: String!
    numberValue: Float
    textValue: String
  }

  " Profile blocks to save: omit a block to keep it, pass null to clear it, pass a value to replace it "
  input Report973ProfileInput {
    groupFigures: Report973GroupFiguresInput
    partEBaseline: Report973PartEBaselineInput
    competitiveEnterprise: Report973CompetitiveEnterpriseInput
    regulation10: Report973Regulation10Input
    declaration: Report973DeclarationInput
    partFInputs: Report973PartFInputsInput
    " At most 200, each cell once; the ids are stored as given (trimmed) "
    cellOverrides: [Report973CellOverrideInput!]
  }

  " Group-level figures; all non-negative "
  input Report973GroupFiguresInput {
    groupRevenueBillions: Float
    groupEmployees: Float
    groupSalaries: Float
  }

  " The Part E baseline of this year; all non-negative. A year without one inherits the latest earlier baseline "
  input Report973PartEBaselineInput {
    israelEmployees: Float
    groupEmployees: Float
    israelSalaries: Float
    groupSalaries: Float
  }

  " Field 5, competitive enterprise. Independent answers; the report raises an issue when both are ticked "
  input Report973CompetitiveEnterpriseInput {
    indirect: Boolean
    directOverride: Boolean
  }

  " Field 7, regulation 10 "
  input Report973Regulation10Input {
    applied: Boolean
  }

  " The signer of the declaration; empty strings are stored as unset "
  input Report973DeclarationInput {
    signerName: String
    signerRole: String
    signedOn: TimelessDate
  }

  " Attribution amounts in NIS; non-negative. A null or omitted amount is none. Ignored for an enterprise with no technological regime "
  input Report973PartFInputsInput {
    productionAttribution: Float
    marketingAttribution: Float
  }

  " A value typed over a computed cell: set exactly one of numberValue and textValue. A number is at most 1e15 in magnitude "
  input Report973CellOverrideInput {
    cellId: String!
    numberValue: Float
    textValue: String
  }
`;
