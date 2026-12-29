import { gql } from 'graphql-modules';

export default gql`
  extend type Report973 {
    " Part D (field 19: the R&D expenses of the enterprise since the development of its benefited asset began, and the nexus ratio), computed from the R&D lines of the books. Only a technological enterprise (PTE or SPTE) files it: for any other company the part is crossed out (its status in applicableParts is NOT_APPLICABLE) and it has no cells "
    partD: Report973PartD!
  }

  " Where the R&D of a line was done "
  enum Report973PartDLocation {
    ISRAEL
    ABROAD
  }

  " What decided how a group of R&D lines was classified: OVERRIDE (the profile's classification overrides), PROFILE (the profile lists the tax category as R&D tools used in Israel, which made the lines the enterprise's own R&D in Israel, row 20, although the vendor is abroad or the sort code is that of subcontractors), BUSINESS (the counterparty's R&D role, relation to the owner or country), DEFAULT (the sort code and Israel) "
  enum Report973RndClassificationSource {
    DEFAULT
    BUSINESS
    PROFILE
    OVERRIDE
  }

  " Part D: R&D expenses and the nexus ratio. The cells cover rows 20 to 26 (cellId D.r<row>.<column>) and the ratio of row 27 (D.r27.total); every cell except the total columns can be overridden with updateReport973Profile "
  type Report973PartD {
    id: ID!
    " In print order: rows 20 to 24 and 26 by the six columns israelQualifying, israelNonQualifying, abroadQualifying, abroadNonQualifying, totalQualifying and totalNonQualifying (D.r22.abroadQualifying); row 25 (total qualifying R&D) by israelQualifying, abroadQualifying and totalQualifying only (D.r25.totalQualifying; its non-qualifying cells are crossed); then the ratio of row 27 in percent in one merged cell (D.r27.total). Blank cells (null values) when Part D could not be computed; empty when the part does not apply. Amounts are whole shekels. The total columns cannot be overridden (they are the Israel plus abroad cells), and they, rows 25 and 26 and the ratio are recomputed from the cells above them after overrides; an override of the ratio must be a percentage from 0 to 100 "
    cells: [Report973Cell!]!
    " The cells the form crosses out and that are not in cells: the non-qualifying cells of row 25, and the Israel and abroad cells of row 27 (the ratio is one merged cell over the total columns) "
    crossedCellIds: [String!]!
    " The nexus ratio (regulation 2) as a fraction from 0 to 1, min(1, 1.3 × qualifying / total) from rows 25 and 26 after overrides, or the row 27 override divided by 100. Null when it cannot be computed (no asset, no books, no R&D): Part F then has no nexus ratio to use "
    nexusRatio: Float
    " Row 25: total qualifying R&D after overrides; null when not known "
    qualifyingRd: Float
    " Row 26: total R&D after overrides; null when not known "
    totalRd: Float
    " The first date whose R&D the part counted: the earliest development start of the pooled assets, or the January 1 after the latest opening balance year; null when nothing was counted "
    startDate: TimelessDate
    " The R&D lines of the books from startDate through the year, grouped by counterparty and tax category, with how each group was classified. Override an exception with updateReport973Profile (rndClassificationOverrides, keyed by each charge in chargeIds and the taxCategoryId); to change every line of a vendor set its rndRole or relatedPartyRelation with updateBusiness instead "
    classification: [Report973RndClassificationRow!]!
  }

  " The R&D lines of one counterparty under one tax category that were classified the same way "
  type Report973RndClassificationRow {
    id: ID!
    " The business on the other side of the ledger records; null when there is none "
    counterpartyId: UUID
    counterpartyName: String
    " The R&D tax category (sort code 920 to 925, 930 or 931) "
    taxCategoryId: UUID!
    taxCategoryName: String
    sortCode: Int!
    " NIS, an expense positive "
    amount: Float!
    " The Part D row: 20 direct, 21 knowledge acquisition, 22 related subcontractor, 23 unrelated subcontractor, 24 loaned employer "
    row: Int!
    location: Report973PartDLocation!
    qualifying: Boolean!
    source: Report973RndClassificationSource!
    " The profile year of the override in force for these lines, the year to show as 'set in 2023'; null when source is not OVERRIDE. Lines whose overrides come from different years are separate rows "
    overrideYear: Int
    " The charges of the lines, sorted: the keys of a classification override together with taxCategoryId "
    chargeIds: [UUID!]!
  }

  extend type Report973Profile {
    " The Part D settings and acquisitions stored on this year's own profile; null when nothing is stored. A member that is null here is not stored on this year and is inherited (see effectivePartDInputs); knowledgeAcquisitions: [] is stored and means none from this year on "
    partDInputs: Report973PartDInputs
    " The Part D inputs in force for this year, each member from the latest profile up to this year that stores it, with that year (to show 'inherited from 2023' and to pre-fill an editor). A member nothing stored up to this year has is null (acquisitions: empty) with a null year "
    effectivePartDInputs: Report973EffectivePartDInputs!
    " Overrides of the Part D classification of the R&D lines of a charge under a tax category, saved on this year's profile, in the order they were saved. Part D reads the overrides of every year up to the report year; for a charge and tax category the latest year's entry replaces an earlier one as a whole, and an entry that sets no member resets the key to the computed values from its year on. They are exceptions: to change every line of a vendor set its rndRole or relatedPartyRelation instead (updateBusiness) "
    rndClassificationOverrides: [Report973RndClassificationOverride!]!
    " The classification overrides in force for this year: the entries of every profile up to this year, one per charge and tax category (the latest year's entry replaces an earlier one as a whole), each with the year of the profile that saved it. An entry with no member set is a reset to the computed values. Use it to show what an override inherited from an earlier year does, and to start editing from it "
    effectiveRndClassificationOverrides: [Report973EffectiveRndClassificationOverride!]!
  }

  " An override of the Part D classification in force for a year, with the year of the profile that saved it "
  type Report973EffectiveRndClassificationOverride {
    chargeId: UUID!
    taxCategoryId: UUID!
    " The Part D row, 20 to 24; null keeps the computed row "
    row: Int
    " Null keeps the computed place "
    location: Report973PartDLocation
    " Null keeps the computed qualifying status "
    qualifying: Boolean
    " The year of the profile that saved this entry: the requested year or an earlier one "
    year: Int!
  }

  " The Part D inputs in force for a year, with the year of the profile that supplied each member "
  type Report973EffectivePartDInputs {
    " Whether R&D by an unrelated party abroad is qualifying; null when no profile up to the year stores it (the default, true, applies) "
    unrelatedAbroadQualifying: Boolean
    " The year of the profile that stored unrelatedAbroadQualifying: the requested year or an earlier one; null when none does "
    unrelatedAbroadQualifyingYear: Int
    " The row 21 acquisitions in force: the whole list of the latest profile up to the year that stores one; empty when none does "
    knowledgeAcquisitions: [Report973KnowledgeAcquisition!]!
    " The year of the profile that stored knowledgeAcquisitions (an empty list stored there counts); null when none does "
    knowledgeAcquisitionsYear: Int
    " The tax categories of R&D tools used in Israel in force: the whole list of the latest profile up to the year that stores one; empty when none does "
    toolsInIsraelTaxCategoryIds: [UUID!]!
    " The year of the profile that stored toolsInIsraelTaxCategoryIds (an empty list stored there counts); null when none does "
    toolsInIsraelTaxCategoryIdsYear: Int
  }

  " Part D settings and inputs "
  type Report973PartDInputs {
    " Whether R&D by an unrelated party abroad is qualifying; null means not stored on this year, so inherited from an earlier year, or true when none stores it "
    unrelatedAbroadQualifying: Boolean
    " Acquisitions of knowledge that were capitalised, so are not in the R&D ledger: they make row 21 together with the records of KNOWLEDGE_ACQUISITION counterparties. This is the whole list in force from this year on: an empty list means none from this year on, null means not stored on this year, so the latest earlier year's list is inherited "
    knowledgeAcquisitions: [Report973KnowledgeAcquisition!]
    " The tax categories of R&D tools (software, cloud services, subscriptions the company's developers work with) that were used in Israel. Their R&D lines are the enterprise's own R&D in Israel (Part D row 20, the Israel columns, qualifying) whatever the country of the vendor, since the place of a tool is where it is used, not where it is bought. It does not apply to a vendor with an rndRole or a relatedPartyRelation of its own, to salary lines, or to a charge a classification override moves to another row; a place override of a charge still wins. The list in force for a report year applies to all the R&D that report counts, the purchases of earlier years included (Part D is cumulative), so saving a list changes this year's report and every later year that inherits it, not the reports of earlier years. Only the format of an id is checked: an id with no R&D line has no effect and is reported by the issue 973.partD.unmatchedToolsCategory. This is the whole list in force from this year on: an empty list means none from this year on, null means not stored on this year, so the latest earlier year's list is inherited "
    toolsInIsraelTaxCategoryIds: [UUID!]
  }

  " A capitalised acquisition of knowledge (Part D row 21) "
  type Report973KnowledgeAcquisition {
    description: String
    " The year of the acquisition: Part D counts it only when it is not before the year its counting starts (the development start year, or the year after the latest opening balance) and not after the report year "
    year: Int!
    " NIS: the seller's R&D expenses when regulation 4 or 7 applies, otherwise the full acquisition cost "
    amount: Float!
    " Where the seller's R&D was done "
    location: Report973PartDLocation!
    " Whether regulation 4 or 7 makes the amount qualifying "
    qualifying: Boolean!
  }

  " A classification of the R&D lines of one charge under one tax category. A member that is null keeps what the rules computed; with every member null it is a reset to the computed values "
  type Report973RndClassificationOverride {
    chargeId: UUID!
    taxCategoryId: UUID!
    " The Part D row, 20 to 24 "
    row: Int
    location: Report973PartDLocation
    qualifying: Boolean
  }

  extend input Report973ProfileInput {
    partDInputs: Report973PartDInputsInput
    " Classification overrides for exceptions, replacing the list saved on this year's profile. At most 500, each charge once per tax category. An entry with none of row, location and qualifying is valid and resets the key to the computed values from this year on. A later year's entry of a key replaces an earlier year's as a whole. To change every line of a vendor use updateBusiness (rndRole, relatedPartyRelation) instead "
    rndClassificationOverrides: [Report973RndClassificationOverrideInput!]
  }

  " Part D settings and inputs. The block is replaced as a whole on this year's profile, but each member is inherited on its own: a member left out (or null) is not stored on this year, so the latest earlier year that stores it applies (the default, true, for unrelatedAbroadQualifying; none for acquisitions and for the R&D tools tax categories). Passing partDInputs: null, or {}, inherits everything. At most 50 acquisitions and 50 tax categories "
  input Report973PartDInputsInput {
    " Whether R&D by an unrelated party abroad is qualifying; left out or null inherits "
    unrelatedAbroadQualifying: Boolean
    " The whole list of acquisitions from this year on. An empty list means none from this year on and stops the inheritance; left out or null inherits the earlier year's list "
    knowledgeAcquisitions: [Report973KnowledgeAcquisitionInput!]
    " The whole list, from this year on, of the tax categories of R&D tools used in Israel (ids of R&D tax categories, as Report973RndClassificationRow.taxCategoryId gives them): their R&D lines count as the enterprise's own R&D in Israel (row 20) even when the vendor is abroad. Use it for software and cloud tools bought abroad and used by developers in Israel; do not list a subcontractor or salary category. The list applies to all the R&D the report of this year counts, the purchases of earlier years included, and to the later years that inherit it. An empty list means none from this year on and stops the inheritance; left out or null inherits the earlier year's list "
    toolsInIsraelTaxCategoryIds: [UUID!]
  }

  " A capitalised acquisition of knowledge (Part D row 21) "
  input Report973KnowledgeAcquisitionInput {
    description: String
    " The year of the acquisition, from 1959 to 2100. An acquisition dated before the development start year (or the year its counting starts) is not counted "
    year: Int!
    " NIS, not negative "
    amount: Float!
    location: Report973PartDLocation!
    qualifying: Boolean!
  }

  " A classification of the R&D lines of one charge under one tax category; a member left out keeps what the rules computed. With every member left out it resets the key to the computed values "
  input Report973RndClassificationOverrideInput {
    chargeId: UUID!
    taxCategoryId: UUID!
    " The Part D row, 20 to 24 "
    row: Int
    location: Report973PartDLocation
    qualifying: Boolean
  }
`;
