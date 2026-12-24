import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Workspace requests still waiting for a decision, oldest first: each is a signed-in person with no business asking for a tenant for their company. Super-admin only. Approve one by creating its tenant (bootstrapNewClient with workspaceRequestId), or decline it (declineWorkspaceRequest) "
    adminWorkspaceRequests: [WorkspaceRequest!]!
  }

  extend type Mutation {
    " Ask for a workspace for the caller's company. The caller is the signed-in person, whose email must be verified; nothing in the input says who is asking. A caller with an open request replaces its details instead of opening a second one. A super-admin then approves or declines it "
    requestWorkspace(input: WorkspaceRequestInput!): WorkspaceRequest!
    " Decline an open workspace request. The reason, when given, is shown to the person who asked. Super-admin only "
    declineWorkspaceRequest(id: UUID!, reason: String): WorkspaceRequest!
  }

  extend type Viewer {
    " the caller's own latest workspace request, with its status and, when it was declined, the reason; null when the caller never sent one "
    workspaceRequest: WorkspaceRequest
  }

  " What a person asking for a workspace says about their company "
  input WorkspaceRequestInput {
    " The company's name, as registered "
    companyName: String!
    " The company's registration number (in Israel, its ח.פ.) "
    companyNumber: String!
    " The banks and credit cards the company uses, in the requester's own words "
    banks: String!
    " The company's accountant, when it has one "
    accountant: String
    " Anything else the requester wants to say "
    note: String
  }

  " A request for a workspace: a company's details, who asked, and what was decided "
  type WorkspaceRequest {
    id: UUID!
    " The verified email of the person who asked, which an approval invites "
    email: String!
    companyName: String!
    " The company's registration number (in Israel, its ח.פ.) "
    companyNumber: String!
    " The banks and credit cards the company uses, in the requester's own words "
    banks: String!
    accountant: String
    note: String
    status: WorkspaceRequestStatus!
    " Why the request was declined; null unless it was declined with a reason "
    declineReason: String
    " When the request was first sent "
    createdAt: DateTime!
    " When its details last changed, or when it was decided "
    updatedAt: DateTime!
    " When it was approved or declined; null while it is open "
    decidedAt: DateTime
    " The tenant created for it; null unless it was approved "
    businessId: UUID
  }

  " Where a workspace request stands "
  enum WorkspaceRequestStatus {
    " waiting for a super-admin's decision "
    PENDING
    " a tenant was created and the requester was invited to it "
    APPROVED
    " refused; the requester may send a new request "
    DECLINED
  }
`;
