import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The people who can be mentioned in a business's discussions (comment threads): its current owners and accountants, by name, for picking whom to mention. Former members are not listed and cannot be mentioned. To mention one in a message, write @[Name](user:<userId>) with their userId; the server writes in their current name. The business must be one this request reads, and the caller an owner or accountant of it "
    discussionMembers(
      " The business whose members to list: the business of the discussion being written "
      businessId: UUID!
    ): [DiscussionPerson!]! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " How many issues (discussions asking a question or naming work still to do) are open, across the businesses this request reads where the caller is an owner or accountant, and how many of those open issues mention the caller. Notes and resolved issues are not counted. For the discussions on one charge, document or transaction use its discussionSummary "
    discussionCounts: DiscussionCounts!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " List and search discussions (comments, notes, questions, comment threads) across the businesses this request reads where the caller is an owner or accountant: open issues, the ones that mention me, or every discussion whose messages contain a text. Open issues come first, then the discussion with the latest message first. No date range: it reaches every discussion, including those on a document in no charge and on a charge left with no items. Discussion.charge links each one to its charge. A cursor connection: ask for the first rows, then pass pageInfo.endCursor as after while pageInfo.hasNextPage (at most 200 per request) "
    discussions(
      " Which discussions to list. Every field is optional and they combine with AND; an empty filter lists every discussion "
      filter: DiscussionFilter!
      " How many discussions to return, 0 to 200; 0 returns none and only counts them in totalCount "
      first: Int = 50
      " A cursor from a previous edge or pageInfo.endCursor; omitted starts from the first discussion. A cursor is a position in the list, so a discussion written or changed between requests can repeat or skip one "
      after: String
    ): DiscussionConnection! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " Which discussions Query.discussions lists. The fields combine with AND "
  input DiscussionFilter {
    " Only open issues: questions or work not yet resolved. Notes and resolved issues are left out "
    openOnly: Boolean
    " Only discussions in which some message mentions the caller (@[Name](user:<userId>)), open or resolved, notes included: the mentions me list. Removed messages mention nobody "
    mentionsMe: Boolean
    " Search text: only discussions with a message that contains it, in any letter case, the first message or a reply, open or resolved. Matched as written (% and _ are plain characters). Removed messages never match, and through an assistant neither do messages an assistant wrote. Empty text searches nothing "
    text: String
  }

  " A window on the discussions that match a DiscussionFilter: open issues first, then the latest message first "
  type DiscussionConnection {
    edges: [DiscussionEdge!]!
    pageInfo: ConnectionPageInfo!
    " How many discussions match the filter, in this window or not "
    totalCount: Int!
  }

  " A discussion and its place in a DiscussionConnection "
  type DiscussionEdge {
    " Pass as after to get the discussions that follow this one "
    cursor: String!
    node: Discussion!
  }

  extend type Mutation {
    " Starts a discussion (a comment thread) on one charge, document or transaction, with its first message. A NOTE records why something was done, for whoever reviews it later; an ISSUE asks a question or names work still to do, and stays open until a member resolves it. Any owner or accountant may start one, and a message written through an assistant is marked as such. The item must belong to the business this request writes to. The text is stored trimmed, 1 to 10,000 characters. Mention a member with @[Name](user:<userId>), a userId from discussionMembers: only current owners and accountants of the business can be mentioned, and the server writes in their current name. Does not change the charge or its accountant approval. Returns the new discussion "
    startDiscussion(input: StartDiscussionInput!): Discussion!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Replies to a discussion (a comment thread) on a charge, document or transaction: adds a message after the others. Any owner or accountant may reply, and a reply written through an assistant is marked as such. The discussion must belong to the business this request writes to. A reply does not reopen a resolved issue, and does not change the charge or its accountant approval. The text is stored trimmed, 1 to 10,000 characters. Mention a member with @[Name](user:<userId>), a userId from discussionMembers: only current owners and accountants of the business can be mentioned, and the server writes in their current name. Returns the whole discussion, with the new message last "
    replyToDiscussion(input: ReplyToDiscussionInput!): Discussion!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Resolves an open issue of a discussion (comment thread): marks the question or work as done, recording who resolved it and when. Any owner or accountant may resolve one. A note is never open or resolved, and an issue already resolved is refused; reopenDiscussion opens it again. The discussion stays on its item with all its messages. Does not change any other discussion, nor the charge or its accountant approval. Not available to assistants: a member resolves issues in Accounter. Returns the whole discussion "
    resolveDiscussion(" The issue to resolve (Discussion.id) " discussionId: UUID!): Discussion!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Reopens a resolved issue of a discussion (comment thread), so it counts as open again and no longer shows who resolved it. Any owner or accountant may reopen one. An issue that is already open, or a note, is refused. A reply does not reopen an issue; this does. Does not change the charge or its accountant approval. Not available to assistants. Returns the whole discussion "
    reopenDiscussion(
      " The resolved issue to reopen (Discussion.id) "
      discussionId: UUID!
    ): Discussion! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Changes a discussion (comment thread) from a note to an issue, or from an issue to a note. Only the member who started it may (see Discussion.canChangeKind). A note turned into an issue is open; an issue turned into a note is no longer open, and loses who resolved it. Setting the kind it already has changes nothing. Does not change the messages, the charge or its accountant approval. Not available to assistants. Returns the whole discussion "
    setDiscussionKind(
      " The discussion to change (Discussion.id) "
      discussionId: UUID!
      " NOTE to make it context that needs no answer; ISSUE to make it an open question or open work "
      kind: DiscussionKind!
    ): Discussion! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Edits a message of a discussion (comment thread): replaces its text, and marks it as edited (DiscussionMessage.editedAt). Only the member who wrote it may, including a message an assistant wrote for them (see DiscussionMessage.isMine); the assistant mark stays. A removed message cannot be edited. The text is stored trimmed, 1 to 10,000 characters; the same text changes nothing. The mentions become those of the new text. Mention a member with @[Name](user:<userId>), a userId from discussionMembers: only current owners and accountants of the business can be mentioned, and the server writes in their current name. Does not change the discussion's state, the charge or its accountant approval. Not available to assistants: a member edits messages in Accounter. Returns the whole discussion "
    editDiscussionMessage(
      " The message to edit (DiscussionMessage.id) "
      messageId: UUID!
      " The new text: plain text, links and mentions (@[Name](user:<userId>)) allowed. 1 to 10,000 characters after trimming "
      content: String!
    ): Discussion! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Removes (deletes) a message of a discussion (comment thread): its text is erased for good and cannot be brought back, and a removed marker stays in its place so the replies around it still make sense. Only the member who wrote it may, including a message an assistant wrote for them (see DiscussionMessage.isMine). Removing the first message keeps the discussion and its replies. Removing a message already removed changes nothing. Does not change the discussion's state, the charge or its accountant approval. Not available to assistants. Returns the whole discussion "
    removeDiscussionMessage(
      " The message to remove (DiscussionMessage.id) "
      messageId: UUID!
    ): Discussion! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " What replyToDiscussion needs: the discussion to answer and the reply "
  input ReplyToDiscussionInput {
    " The discussion to reply to (Discussion.id) "
    discussionId: UUID!
    " The reply: plain text, links and mentions (@[Name](user:<userId>)) allowed. 1 to 10,000 characters after trimming "
    content: String!
  }

  " What startDiscussion needs: the item to discuss, the kind of discussion and its first message "
  input StartDiscussionInput {
    " The charge, document or transaction the discussion is about. Set exactly one of its fields "
    item: DiscussionItemInput!
    " NOTE to explain a decision or give context; ISSUE for a question or work that needs an answer "
    kind: DiscussionKind!
    " The first message: plain text, links and mentions (@[Name](user:<userId>)) allowed. 1 to 10,000 characters after trimming "
    content: String!
  }

  " The one item a discussion is attached to. Set exactly one field "
  input DiscussionItemInput {
    " A charge: the discussion is on the charge itself, and stays on it when its documents or transactions move "
    chargeId: UUID
    " A document (invoice, receipt...): the discussion follows the document, and shows on whichever charge holds it "
    documentId: UUID
    " A bank or card transaction: the discussion follows the transaction, and shows on whichever charge holds it "
    transactionId: UUID
  }

  " Whether a discussion records reasoning or asks for an answer "
  enum DiscussionKind {
    " A note: explains a decision or gives context. It is never open or resolved "
    NOTE
    " An issue: a question or work to do. It is open until a member resolves it "
    ISSUE
  }

  " A discussion (comment thread) about one charge, document or transaction of a business: a first message and any replies. A note explains a decision; an issue is a question or open work "
  type Discussion {
    id: UUID!
    " NOTE or ISSUE "
    kind: DiscussionKind!
    " True for an issue that is still open (not resolved). Always false for a note "
    isOpen: Boolean!
    " The charge the discussion was written on, when it is on a charge itself; null when it is on a document or a transaction "
    onCharge: Charge
    " The document the discussion was written on, when it is on a document; null otherwise "
    onDocument: Document
    " The transaction the discussion was written on, when it is on a transaction; null otherwise "
    onTransaction: Transaction
    " The charge the discussion shows on now: its own charge, or the charge that holds its document or transaction today. Null for a document that is not in any charge "
    charge: Charge
    " For a discussion whose document was deleted and that moved up to the document's charge: which document it was (its type, number and date). Null otherwise "
    removedItemLabel: String
    " When the discussion was started "
    createdAt: DateTime!
    " The member who started the discussion "
    startedBy: DiscussionPerson!
    " When the issue was resolved. Null while it is open, and always null for a note "
    resolvedAt: DateTime
    " The member who resolved the issue: under their name as it is now, or the name they had when they resolved it if they are no longer a member. Null while it is open, and always null for a note "
    resolvedBy: DiscussionPerson
    " True when the member reading it started the discussion, so they may change it between note and issue (setDiscussionKind). Always false through an assistant, which cannot change it "
    canChangeKind: Boolean!
    " The messages, oldest first: the first message, then the replies "
    messages: [DiscussionMessage!]!
  }

  " One message of a discussion: the first one or a reply "
  type DiscussionMessage {
    id: UUID!
    " The text: plain text with links, and mentions of members written as @[Name](user:<userId>). Null when it was removed, or when it is withheld from this request (see contentState) "
    content: String
    " Whether content is shown: SHOWN, REMOVED by its author, or WITHHELD because an assistant wrote it and an assistant is reading it "
    contentState: DiscussionContentState!
    " When the message was written "
    createdAt: DateTime!
    " The member who wrote the message, or for whom an assistant wrote it "
    author: DiscussionPerson!
    " True when an AI assistant wrote the message on its author's behalf "
    byAssistant: Boolean!
    " When its author last edited the message. Null when it was never edited "
    editedAt: DateTime
    " When its author removed the message. Null while it is shown; once removed, its text is gone for good "
    removedAt: DateTime
    " True when the member reading it wrote the message, or an assistant wrote it for them, so they may edit or remove it (editDiscussionMessage, removeDiscussionMessage). Always false through an assistant, which cannot edit or remove messages "
    isMine: Boolean!
  }

  " Whether a discussion message's text is shown to the one reading it "
  enum DiscussionContentState {
    " The text is in content "
    SHOWN
    " Its author removed the message: the text is gone, and the message stays only to keep the replies in place "
    REMOVED
    " An AI assistant wrote the message, and this request comes through an assistant: the text is not given to assistants. People see it "
    WITHHELD
  }

  " A member of the business who wrote in a discussion, now or in the past, or who can be mentioned in one "
  type DiscussionPerson {
    " The member's user id "
    userId: UUID!
    " The member's name: as it is now for a current member of the discussion's business; for a former member, the name they had when they wrote. Unknown member when no name was ever known "
    name: String!
    " True when the person is no longer a member of the discussion's business. Their messages stay, under the name they had, and they cannot be mentioned "
    isFormerMember: Boolean!
  }

  " How many discussions (comment threads) an item has, for the marker shown beside it "
  type DiscussionSummary {
    " Every discussion: notes and issues, open or resolved. Zero when there are none "
    total: Int!
    " The open issues: questions or work not yet resolved. Zero when there are only notes and resolved issues "
    open: Int!
  }

  " Counts of open issues for the one asking: what needs an answer in their businesses "
  type DiscussionCounts {
    " Open issues (not yet resolved) on every charge, document and transaction of the businesses counted, including documents in no charge "
    openIssues: Int!
    " Open issues in which some message mentions the caller (@[Name](user:<userId>)). Notes, resolved issues and removed messages do not count, and an issue counts once however often it mentions them "
    openIssuesMentioningMe: Int!
  }

  extend input ChargeFilter {
    " Include only charges with an open issue (a discussion asking a question or naming work, not yet resolved) on the charge itself or on any document or transaction it holds. Notes and resolved issues do not count. Combines with every other filter, the dates included "
    withOpenIssues: Boolean
  }

  extend interface Charge {
    " The discussions (notes and issues, open or resolved) shown on the charge: those on the charge itself, and those on every document and transaction it holds now. Oldest first; each one says which item it is on "
    discussions: [Discussion!]!
    " How many discussions the charge shows (its own, and those on every document and transaction it holds now), and how many of them are open issues: the marker on the charges list "
    discussionSummary: DiscussionSummary!
  }

  extend type CommonCharge {
    discussions: [Discussion!]!
    discussionSummary: DiscussionSummary!
  }

  extend type FinancialCharge {
    discussions: [Discussion!]!
    discussionSummary: DiscussionSummary!
  }

  extend type ConversionCharge {
    discussions: [Discussion!]!
    discussionSummary: DiscussionSummary!
  }

  extend type SalaryCharge {
    discussions: [Discussion!]!
    discussionSummary: DiscussionSummary!
  }

  extend type InternalTransferCharge {
    discussions: [Discussion!]!
    discussionSummary: DiscussionSummary!
  }

  extend type DividendCharge {
    discussions: [Discussion!]!
    discussionSummary: DiscussionSummary!
  }

  extend type BusinessTripCharge {
    discussions: [Discussion!]!
    discussionSummary: DiscussionSummary!
  }

  extend type MonthlyVatCharge {
    discussions: [Discussion!]!
    discussionSummary: DiscussionSummary!
  }

  extend type BankDepositCharge {
    discussions: [Discussion!]!
    discussionSummary: DiscussionSummary!
  }

  extend type CreditcardBankCharge {
    discussions: [Discussion!]!
    discussionSummary: DiscussionSummary!
  }

  extend type ForeignSecuritiesCharge {
    discussions: [Discussion!]!
    discussionSummary: DiscussionSummary!
  }

  extend interface Document {
    " The discussions (notes and issues, open or resolved) on this one document, oldest first. Unlike Charge.discussions, it leaves out the charge's own and those on its other documents and transactions. Use it for a document shown outside its charge, or one in no charge "
    discussions: [Discussion!]!
    " How many discussions are on this one document, and how many of them are open issues: the marker on its row. Leaves out the charge's own and those on its other items "
    discussionSummary: DiscussionSummary!
  }

  extend interface FinancialDocument {
    " The discussions (notes and issues, open or resolved) on this one document, oldest first "
    discussions: [Discussion!]!
    " How many discussions are on this one document, and how many of them are open issues "
    discussionSummary: DiscussionSummary!
  }

  extend type Invoice {
    discussions: [Discussion!]!
    discussionSummary: DiscussionSummary!
  }

  extend type Proforma {
    discussions: [Discussion!]!
    discussionSummary: DiscussionSummary!
  }

  extend type Receipt {
    discussions: [Discussion!]!
    discussionSummary: DiscussionSummary!
  }

  extend type InvoiceReceipt {
    discussions: [Discussion!]!
    discussionSummary: DiscussionSummary!
  }

  extend type CreditInvoice {
    discussions: [Discussion!]!
    discussionSummary: DiscussionSummary!
  }

  extend type Unprocessed {
    discussions: [Discussion!]!
    discussionSummary: DiscussionSummary!
  }

  extend type OtherDocument {
    discussions: [Discussion!]!
    discussionSummary: DiscussionSummary!
  }

  extend interface Transaction {
    " The discussions (notes and issues, open or resolved) on this one bank or card transaction, oldest first. Unlike Charge.discussions, it leaves out the charge's own and those on its other transactions and documents "
    discussions: [Discussion!]!
    " How many discussions are on this one transaction, and how many of them are open issues: the marker on its row. Leaves out the charge's own and those on its other items "
    discussionSummary: DiscussionSummary!
  }

  extend type CommonTransaction {
    discussions: [Discussion!]!
    discussionSummary: DiscussionSummary!
  }

  extend type ConversionTransaction {
    discussions: [Discussion!]!
    discussionSummary: DiscussionSummary!
  }
`;
