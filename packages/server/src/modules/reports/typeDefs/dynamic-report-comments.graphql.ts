import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " every comment thread of a template, with its messages. Fetched on its own so posting never refetches the template. Covers the request's business; threads come oldest first, resolved ones included, and an unknown template name gives an empty list "
    dynamicReportThreads(
      " the dynamic report template's name, as in DynamicReportInfo.name "
      templateName: String!
    ): [DynamicReportThread!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " posts a message on a node's thread, creating the thread on first use and reopening it if resolved. Allowed on locked templates. Needs a signed-in user (an API key is refused), and fails when the request's business has no template with that name "
    addDynamicReportComment(input: AddDynamicReportCommentInput!): DynamicReportThread!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " edits one of the caller's own messages. Fails with one error when the message does not exist, was deleted or was written by someone else "
    editDynamicReportComment(
      " the message's ID "
      id: UUID!
      " the new text, replacing the old one: trimmed, 1 to 10,000 characters "
      content: String!
    ): DynamicReportComment!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " soft-deletes one of the caller's own messages: it stays in its thread with null content and a deletedAt time. There is no way to restore it. Fails when the message does not exist, was already deleted or was written by someone else "
    deleteDynamicReportComment(" the message's ID " id: UUID!): DynamicReportComment!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
    " Marks a comment thread of the request's business as resolved, or reopens it. Any owner or accountant of the business may do it, not only the thread's authors, but it needs a signed-in user (an API key is refused). Resolving a thread that is already resolved keeps the original resolver and time "
    setDynamicReportThreadResolved(
      " the thread's ID, from dynamicReportThreads "
      threadId: UUID!
      " true to resolve the thread, false to reopen it "
      resolved: Boolean!
    ): DynamicReportThread!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
  }

  " the kind of report node a thread is attached to "
  enum DynamicReportNodeKind {
    " a single account row (a financial entity) "
    LEAF
    " a heading row that sums the rows under it "
    BRANCH
  }

  " the discussion on one report node, shared by every period the template is viewed for "
  type DynamicReportThread {
    id: UUID!
    " the id of the report node the thread is attached to (DynamicReportNode.id); a template has one thread per node "
    nodeId: String!
    nodeKind: DynamicReportNodeKind!
    " the node's row text when the thread was last posted to, for a node no longer in the report "
    nodeLabel: String!
    " when the thread's first message was posted "
    createdAt: DateTime!
    " when the thread was resolved; null while it is open "
    resolvedAt: DateTime
    " display name; null when the user is gone "
    resolvedBy: String
    " oldest first (created_at, id) "
    messages: [DynamicReportComment!]!
  }

  " one message in a dynamic report thread "
  type DynamicReportComment {
    id: UUID!
    " null once deleted "
    content: String
    createdAt: DateTime!
    " when the text was last edited; null when it never was "
    editedAt: DateTime
    " when the message was deleted; null for a live message "
    deletedAt: DateTime
    " display name (BusinessUser name ?? email); null → 'a former user' "
    author: String
    " whether the caller wrote this message, and so may edit or delete it "
    isMine: Boolean!
    " the period of the view the message was written in "
    fromDate: TimelessDate!
    " the period of the view the message was written in "
    toDate: TimelessDate!
    " the owner of the view the message was written in "
    scopeOwnerId: UUID!
  }

  " a message to post on a report node's thread "
  input AddDynamicReportCommentInput {
    " the name of an existing dynamic report template of the request's business "
    templateName: String!
    " the id of the report node to comment on (DynamicReportNode.id): for a leaf, the financial entity's ID. At most 200 characters "
    nodeId: String!
    " whether the node is an account row or a heading "
    nodeKind: DynamicReportNodeKind!
    " the node's current row text "
    nodeLabel: String!
    " the message text: trimmed, 1 to 10,000 characters "
    content: String!
    " first day of the period the report was viewed for (YYYY-MM-DD); not after toDate "
    fromDate: TimelessDate!
    " last day of the period the report was viewed for (YYYY-MM-DD) "
    toDate: TimelessDate!
    " the business whose figures the report was showing "
    scopeOwnerId: UUID!
  }
`;
