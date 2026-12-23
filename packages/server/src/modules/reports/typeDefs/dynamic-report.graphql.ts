import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " A saved dynamic report template of the request's business, by name. A dynamic report is a user-built financial statement layout (for example a balance sheet or a profit and loss): a tree of headings whose leaves are the accounts to sum. The template holds the layout only; the figures of a period come from businessTransactionsSumFromLedgerRecords, or from a saved baseline (dynamicReportSnapshot). Fails when no template has that name "
    dynamicReport(
      " the template's exact name, unique within the business "
      name: String!
    ): DynamicReportInfo! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Every dynamic report template of the request's business, each with its layout and the list of its saved baselines. Not paginated and in no fixed order "
    allDynamicReports: [DynamicReportInfo!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " One saved baseline of a dynamic report with its payload: the tree, the value of every leaf and the reviewer statuses, as they stood when it was saved. Null when no baseline you may read has that ID. Get the IDs from DynamicReportInfo.snapshots "
    dynamicReportSnapshot(" the baseline's ID " id: UUID!): DynamicReportSnapshot
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Saves a new layout over an existing dynamic report template of the request's business, replacing the whole tree, and optionally records a baseline of the figures in the same transaction. Refused while the template is locked, and when no template has that name. The template's period (fromDate, toDate) changes only when a snapshot is given "
    updateDynamicReportTemplate(
      " the name of the template to overwrite "
      name: String!
      " the whole tree as a JSON string: an array of nodes shaped like DynamicReportNode (id, parent, text, droppable, data with nodeType, isOpen and optional hebrewText, sortCode and, on a branch, oppositeSide: { side: debit or credit, branchId }). Unknown keys are rejected. Nodes left out are removed from the template "
      template: String!
      " the figures on screen for this save, stored as a baseline for later comparison; omit to save the layout only "
      snapshot: DynamicReportSnapshotInput
    ): DynamicReportInfo!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Renames a dynamic report template of the request's business. Its baselines, comment threads and the annual audit working-template choices that point at it follow the new name. Refused while the template is locked, and when no template has the old name "
    updateDynamicReportTemplateName(
      " the current name "
      name: String!
      " the new name; it must not be used by another template of the business "
      newName: String!
    ): DynamicReportInfo!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Creates a dynamic report template for the request's business, optionally with a first baseline of the figures, in one transaction. Fails when a template with that name already exists "
    insertDynamicReportTemplate(
      " the new template's name, unique within the business "
      name: String!
      " the tree as a JSON string: an array of nodes shaped like DynamicReportNode; see updateDynamicReportTemplate "
      template: String!
      " the figures on screen, stored as the template's first baseline; its approvals are ignored. Omit to save the layout only "
      snapshot: DynamicReportSnapshotInput
    ): DynamicReportInfo!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    # Unlike a save, this writes only a snapshot row, so it is permitted while the template is
    # locked: a draft locked by an annual-audit sign-off holds no baseline of its own and could
    # otherwise never start tracking changes. The tree argument is the report as it is being
    # shown — a legacy template is migrated in the client, and a baseline has to match what the
    # user sees.
    " records a baseline for a template without modifying the template itself. Allowed while the template is locked; fails when no template has that name "
    captureDynamicReportBaseline(
      " the name of the existing template "
      name: String!
      " the tree to store with the baseline, as a JSON string shaped like the template argument of updateDynamicReportTemplate; it is not written to the template "
      tree: String!
      " the figures to record "
      snapshot: DynamicReportSnapshotInput!
    ): DynamicReportInfo!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Deletes a dynamic report template of the request's business together with all its saved baselines and comment threads, and clears the annual audit working-template choices that point at it. Returns the deleted template's name. Refused while the template is locked (unlock it first), and when no template has that name "
    deleteDynamicReportTemplate(" the name of the template to delete " name: String!): String!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
    " Locks a dynamic report template of the request's business: until it is unlocked it cannot be saved over, renamed or deleted (baselines and comments can still be added). To lock a template as a year's final report use setAnnualAuditStep09Status instead, which also records the sign-off "
    lockDynamicReportTemplate(
      " the name of the template to lock "
      name: String!
    ): DynamicReportInfo!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Unlocks a dynamic report template of the request's business so it can be edited again. It also withdraws the annual audit step 09 sign-off of every year that used this template as a final report: the template is removed from that step's evidence and the step goes back to PENDING or IN_PROGRESS. The two writes are not one transaction "
    unlockDynamicReportTemplate(
      " the name of the template to unlock "
      name: String!
    ): DynamicReportInfo!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
  }

  " a saved dynamic report template: a named statement layout of one business, with its saved baselines "
  type DynamicReportInfo {
    " the owner business ID followed by the template name "
    id: ID!
    " the template's name, unique within the business; the key the mutations take "
    name: String!
    " the layout as a flat list of nodes; each node points at its parent "
    template: [DynamicReportNode!]!
    " when the template was created "
    created: DateTime!
    " when the template was last changed "
    updated: DateTime!
    " whether the template is locked against saving, renaming and deleting "
    isLocked: Boolean!
    " period this report was built for; null for templates saved before periods were tracked "
    fromDate: TimelessDate
    " period this report was built for; null for templates saved before periods were tracked "
    toDate: TimelessDate
    " saved baselines, newest first "
    snapshots: [DynamicReportSnapshotMeta!]!
  }

  " a saved baseline, without its payload — enough to populate a picker "
  type DynamicReportSnapshotMeta {
    " pass to dynamicReportSnapshot to load the payload "
    id: UUID!
    " when the baseline was saved "
    createdAt: DateTime!
    " ID of the user who saved it; null when saved without a user, such as with an API key "
    createdBy: String
    " first day of the period the figures cover "
    fromDate: TimelessDate!
    " last day of the period the figures cover "
    toDate: TimelessDate!
    " the owner the sums were queried for, which need not be the template's owner "
    scopeOwnerId: UUID!
  }

  " a saved baseline: the report tree and its figures as they stood at that save "
  type DynamicReportSnapshot {
    id: UUID!
    " when the baseline was saved "
    createdAt: DateTime!
    " ID of the user who saved it; null when saved without a user, such as with an API key "
    createdBy: String
    " first day of the period the figures cover "
    fromDate: TimelessDate!
    " last day of the period the figures cover "
    toDate: TimelessDate!
    " the owner the sums were queried for, which need not be the template's owner "
    scopeOwnerId: UUID!
    " the layout as it was saved with the baseline "
    tree: [DynamicReportNode!]!
    " leaf values only; branch sums are recomputed from these "
    values: [DynamicReportSnapshotValue!]!
    " the reviewer status of each counted leaf; a leaf with no entry is UNAPPROVED. Empty on snapshots saved before approvals existed "
    approvals: [DynamicReportLeafApproval!]!
  }

  " a report leaf's reviewer status as stamped by the server at save time "
  type DynamicReportLeafApproval {
    " the financial entity (account) of the leaf "
    entityId: UUID!
    " the reviewer's status of the leaf "
    status: AccountantStatus!
    " when the status was set; an unchanged status keeps its earlier time across saves "
    setAt: DateTime!
    " display name (BusinessUser name ?? email); null when set by the system or by a user who can no longer be resolved "
    setBy: String
    " true when the server set the status itself: an APPROVED leaf went back to PENDING because its ledger records changed "
    isSystem: Boolean!
  }

  " one financial entity's value at the moment of a save "
  type DynamicReportSnapshotValue {
    " the financial entity (account) of the leaf "
    entityId: UUID!
    " the leaf's sum as it was on screen, in the sign and currency the client submitted "
    value: Float!
    " the entity's ledger fingerprint at save time; null on snapshots saved before fingerprints existed "
    fingerprint: String
  }

  " the figures on screen at save time, captured as the baseline for later diffs "
  input DynamicReportSnapshotInput {
    " first day of the period the figures cover (YYYY-MM-DD); not after toDate "
    fromDate: TimelessDate!
    " last day of the period the figures cover (YYYY-MM-DD) "
    toDate: TimelessDate!
    " the business the sums were queried for "
    scopeOwnerId: UUID!
    " the value of every leaf of the tree, at most 10,000 entries "
    values: [DynamicReportSnapshotValueInput!]!
    " the effective status of every counted leaf; stamped by the server. When omitted or null, the previous comparable snapshot's statuses are carried forward. Ignored when a template is created "
    approvals: [DynamicReportLeafApprovalInput!]
  }

  " a reviewer's status for one report leaf, as submitted with a save "
  input DynamicReportLeafApprovalInput {
    " the financial entity (account) of the leaf; each entity at most once, and entries for entities that are not leaves of the saved tree are dropped "
    entityId: UUID!
    " the status to record. APPROVED over ledger records that changed since the previous baseline counts as a new sign-off "
    status: AccountantStatus!
  }

  " one financial entity's value at the moment of a save "
  input DynamicReportSnapshotValueInput {
    " the financial entity (account) of the leaf "
    entityId: UUID!
    " the leaf's sum as shown on screen; a finite number "
    value: Float!
    " the entity's ledgerFingerprint as it was on screen "
    fingerprint: String!
  }

  " a single node of dynamic report template "
  type DynamicReportNode {
    " for a leaf, the ID of its financial entity (account); for a branch, an ID unique within the tree "
    id: ID!
    " the id of the node's parent branch "
    parent: String!
    " the row's label "
    text: String!
    " true for a branch (a heading that sums its children), false for a leaf (one account) "
    droppable: Boolean!
    data: DynamicReportNodeData!
  }

  " data of a single node of dynamic report template "
  type DynamicReportNodeData {
    " one of synthetic-branch (a free heading), sort-code-branch (a heading that stands for a sort code) or financial-entity (a leaf) "
    nodeType: String!
    " whether the branch is shown expanded "
    isOpen: Boolean!
    " the row's label in Hebrew, when one was entered "
    hebrewText: String
    " the sort code a sort-code-branch stands for "
    sortCode: Int
    " on a branch: where the accounts under it whose balance is on the other side are shown, such as suppliers paid ahead shown under advances to suppliers; null when every account is shown where it is placed "
    oppositeSide: DynamicReportOppositeSide
  }

  " a branch's rule for splitting its accounts by the side of their balance, as audited statements present a group of counterparties: the accounts whose balance is on the given side are shown and summed under another branch "
  type DynamicReportOppositeSide {
    " debit or credit: the side of the balances that move "
    side: String!
    " the id of the branch those accounts are shown under "
    branchId: String!
  }
`;
