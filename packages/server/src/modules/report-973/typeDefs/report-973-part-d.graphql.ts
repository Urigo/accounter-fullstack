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

  " What decided how a group of R&D lines was classified: OVERRIDE (the profile's classification overrides), BUSINESS (the counterparty's R&D role, relation to the owner or country), DEFAULT (the sort code and Israel) "
  enum Report973RndClassificationSource {
    DEFAULT
    BUSINESS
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
    " The charges of the lines, sorted: the keys of a classification override together with taxCategoryId "
    chargeIds: [UUID!]!
  }

  extend type Report973Profile {
    " Part D settings and the capitalised knowledge acquisitions of row 21 saved on this year's profile; null when none is stored. Part D reads them cumulatively: a year with no block of its own uses the latest earlier year's, and saving a block with knowledgeAcquisitions: [] stops that "
    partDInputs: Report973PartDInputs
    " Overrides of the Part D classification of the R&D lines of a charge under a tax category, saved on this year's profile, in the order they were saved. Part D reads the overrides of every year up to the report year, the latest year winning per charge and tax category. They are exceptions: to change every line of a vendor set its rndRole or relatedPartyRelation instead (updateBusiness) "
    rndClassificationOverrides: [Report973RndClassificationOverride!]!
  }

  " Part D settings and inputs "
  type Report973PartDInputs {
    " Whether R&D by an unrelated party abroad is qualifying; null means the default, true "
    unrelatedAbroadQualifying: Boolean
    " Acquisitions of knowledge that were capitalised, so are not in the R&D ledger: they make row 21 together with the records of KNOWLEDGE_ACQUISITION counterparties "
    knowledgeAcquisitions: [Report973KnowledgeAcquisition!]!
  }

  " A capitalised acquisition of knowledge (Part D row 21) "
  type Report973KnowledgeAcquisition {
    description: String
    " The year of the acquisition: Part D counts it only when it falls after the year of the asset's opening balance and is not after the report year "
    year: Int!
    " NIS: the seller's R&D expenses when regulation 4 or 7 applies, otherwise the full acquisition cost "
    amount: Float!
    " Where the seller's R&D was done "
    location: Report973PartDLocation!
    " Whether regulation 4 or 7 makes the amount qualifying "
    qualifying: Boolean!
  }

  " A classification of the R&D lines of one charge under one tax category. A member that is null keeps what the rules computed "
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
    " Classification overrides for exceptions, replacing the list saved on this year's profile. At most 500, each charge once per tax category; each needs at least one of row, location and qualifying. To change every line of a vendor use updateBusiness (rndRole, relatedPartyRelation) instead "
    rndClassificationOverrides: [Report973RndClassificationOverrideInput!]
  }

  " Part D settings and inputs. The block is replaced as a whole: what is left out is cleared, not kept (unrelatedAbroadQualifying left out is the default, true). At most 50 acquisitions. Part D uses the latest year's block up to the report year, so a later year inherits it until it saves its own "
  input Report973PartDInputsInput {
    unrelatedAbroadQualifying: Boolean
    knowledgeAcquisitions: [Report973KnowledgeAcquisitionInput!]
  }

  " A capitalised acquisition of knowledge (Part D row 21) "
  input Report973KnowledgeAcquisitionInput {
    description: String
    " The year of the acquisition, from 2017 to 2100 "
    year: Int!
    " NIS, not negative "
    amount: Float!
    location: Report973PartDLocation!
    qualifying: Boolean!
  }

  " A classification of the R&D lines of one charge under one tax category; a member left out keeps what the rules computed "
  input Report973RndClassificationOverrideInput {
    chargeId: UUID!
    taxCategoryId: UUID!
    " The Part D row, 20 to 24 "
    row: Int
    location: Report973PartDLocation
    qualifying: Boolean
  }
`;
