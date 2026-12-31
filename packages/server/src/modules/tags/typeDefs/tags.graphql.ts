import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Every tag the caller can read: the hierarchical labels (categories) charges are grouped by. Not paginated. Use it to find a tag id before filtering or tagging charges "
    allTags: [Tag!]! @requiresAuth
  }

  extend type Mutation {
    " Creates a tag for the request's primary business. Returns only true, not the new tag: read allTags to get its id "
    addTag(
      name: String!
      " The parent tag. Omitted, null or the all-zero UUID: a top-level tag "
      parentId: UUID
    ): Boolean! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"]) @agent
    " Deletes a tag. Fails while the tag is on a charge, is the parent of another tag or is referenced by the admin context: remove those links first. Returns true even when no tag has that id "
    deleteTag(id: UUID!): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
    " Sets the parent of a tag. The same change is available through updateTag "
    updateTagParent(
      id: UUID!
      " The new parent tag. Omitted, null or the all-zero UUID: the tag becomes top-level "
      parentId: UUID
    ): Boolean! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Stores the fractional part of a charge that is attributed to one of its tags. No query field returns the stored part "
    updateTagPart(tagId: UUID!, chargeId: UUID!, part: Float!): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Renames a tag and / or moves it under another parent. The two changes are separate writes, not one database transaction. Returns only true "
    updateTag(id: UUID!, fields: UpdateTagFieldsInput!): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Add and/or remove tags across many charges at once; returns the updated charges. Tags that are not listed stay as they are, so this is the safe way to tag charges: UpdateChargeInput.tags replaces the whole tag set instead. An id in both lists ends up added, and adding a tag a charge already has changes nothing. Accountant approval is not affected. Not one database transaction. No charges, or no tag changes, comes back as CommonError. "
    batchUpdateChargesTags(
      " The charges to tag "
      chargeIds: [UUID!]!
      " Tags to add to every listed charge "
      addTagIds: [UUID!]
      " Tags to remove from every listed charge "
      removeTagIds: [UUID!]
    ): BatchUpdateChargesTagsResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
  }

  " The fields updateTag can set "
  input UpdateTagFieldsInput {
    " New name. Omitted, null or empty: the name is kept "
    name: String
    " New parent tag; the all-zero UUID makes the tag top-level. Omitted or null: the parent is kept "
    parentId: UUID
  }

  " result type for batchUpdateChargesTags "
  union BatchUpdateChargesTagsResult = BatchUpdateChargesTagsSuccessfulResult | CommonError

  " successful result of batchUpdateChargesTags "
  type BatchUpdateChargesTagsSuccessfulResult {
    " the listed charges, as they are after the update "
    charges: [Charge!]!
  }

  extend interface Charge {
    " the tags (categories) the user put on the charge. A charge with no tags is reported as missing info "
    tags: [Tag!]!
  }

  extend type CommonCharge {
    tags: [Tag!]!
  }

  extend type FinancialCharge {
    tags: [Tag!]!
  }

  extend type ConversionCharge {
    tags: [Tag!]!
  }

  extend type SalaryCharge {
    tags: [Tag!]!
  }

  extend type InternalTransferCharge {
    tags: [Tag!]!
  }

  extend type DividendCharge {
    tags: [Tag!]!
  }

  extend type BusinessTripCharge {
    tags: [Tag!]!
  }

  extend type MonthlyVatCharge {
    tags: [Tag!]!
  }

  extend type BankDepositCharge {
    tags: [Tag!]!
  }

  extend type CreditcardBankCharge {
    tags: [Tag!]!
  }

  extend type ForeignSecuritiesCharge {
    tags: [Tag!]!
  }

  " A hierarchical label (category) for grouping charges. Tags form a tree, and a charge can carry several "
  type Tag {
    name: String!
    id: UUID!
    " the business the tag belongs to "
    ownerId: UUID!
    " the parent tag; null for a top-level tag "
    parent: Tag
    " names of the tag's ancestors, from the root down to its parent, without the tag's own name; null for a top-level tag "
    namePath: [String!]
    " the tag's ancestors, from the root down to its parent; empty for a top-level tag "
    fullPath: [Tag!]
  }

  extend input UpdateChargeInput {
    " Replaces the charge's whole tag set: tags not listed are removed, and an empty list removes them all. To add or remove single tags use batchUpdateChargesTags. Does not affect accountant approval "
    tags: [TagInput!]
  }

  " A reference to an existing tag "
  input TagInput {
    " The tag id: a UUID, although typed String "
    id: String!
  }
`;
