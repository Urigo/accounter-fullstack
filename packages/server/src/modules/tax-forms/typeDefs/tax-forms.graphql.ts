import { gql } from 'graphql-modules';

export default gql`
  extend type Mutation {
    " Saves a tax form of a year as its draft: every value it shows now, what Accounter computes for each, and the date and hash of the file for the tax authority when the form has no errors. One draft is kept per business, form and year, so saving replaces the one before. The form then marks what is computed differently since. The typed values are not part of this: they are saved by the form's own mutations. Allowed with validation errors and in a year whose ledger is locked. Refused (REPORT_FINALIZED) once the year's form is final "
    saveTaxFormDraft(
      " the form "
      form: TaxForm!
      " the tax year, such as 2025 "
      year: Int!
      " the business; omitted = the request's active business, which an explicit one must equal for the write to go through "
      ownerId: UUID
    ): TaxFormDraft! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Finalizes a tax form of a year, once and for good, when it is signed or transmitted: stores all its data, the file for the tax authority and the official form filled in from it. There is one final copy per business, form and year; it is never changed, replaced or deleted, and the form's values can no longer be typed. Allowed in a year whose ledger is locked. Refused while the form has validation errors or a warning that something was left out of the file, before the year ends unless a reason is given, when the file is no longer the one named by fileHash, and (REPORT_FINALIZED) when the year's form is already final "
    finalizeTaxForm(
      " the form "
      form: TaxForm!
      " the tax year, such as 2025 "
      year: Int!
      " the business; omitted = the request's active business, which an explicit one must equal for the write to go through "
      ownerId: UUID
      " the date of the file that was reviewed or transmitted, so that it can be made final on a later day. Not a day that has not come yet "
      fileDate: TimelessDate!
      " the contentHash of the file that was reviewed or transmitted, so that no other one is made final "
      fileHash: String!
      " why the form is finalized although the year has not ended; required only then "
      reason: String
    ): TaxFormFinal! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " A tax form that has a draft and a final copy "
  enum TaxForm {
    " form 1214, the annual company report "
    FORM_1214
  }

  " Which copy of a year's tax form to read, and which copy a form is "
  enum TaxFormVersion {
    " computed now from the books and the typed values; changes when they change "
    DRAFT
    " the copy stored when the year's form was finalized "
    FINAL
  }

  " The draft of a tax form: the form as a person last saved it "
  type TaxFormDraft {
    " the business, the form and the year "
    id: ID!
    " when it was saved "
    savedAt: DateTime!
  }

  " The final copy of a tax form "
  type TaxFormFinal {
    " the business, the form and the year "
    id: ID!
    " when the form was finalized "
    finalizedAt: DateTime!
    " why it was finalized although the year had not ended; null when it had "
    reason: String
    " SHA-256 of the file for the tax authority, in hex "
    fileHash: String!
  }

  " A cell of a tax form: what it shows, and what Accounter computes for it. A cell can be both overridden and changed since the draft "
  type TaxFormCell {
    " the cell, as a path into the form such as company.phone, or declarations.dividendDistributed: the paths the validation issues name. A shareholder is named by ID number and not by row, as in shareholders[123456782].salaryMonths1To9; those who share a placeholder number have their name after it "
    cellId: String!
    " what the form shows, as text; null when the cell is empty "
    value: String
    " what Accounter fills the cell with when nobody types in it; null when it has nothing for it "
    computedValue: String
    " whether a person typed the value "
    typed: Boolean!
    " whether a person typed it over what Accounter fills in. True also when the two are equal: a typed value stays when the books change "
    overridden: Boolean!
    " what Accounter computed for the cell when the draft was last saved; null without a draft, or when it had nothing "
    draftComputedValue: String
    " whether Accounter now computes something else for the cell than when the draft was last saved. False without a draft, and on the final copy "
    changedSinceDraft: Boolean!
  }
`;
