import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Every tenant on the platform. Super-admin only. "
    adminTenants: [AdminTenant!]!
  }

  extend type Mutation {
    " Create a tenant with its reference data and invite its owner. Super-admin only "
    bootstrapNewClient(input: BootstrapClientInput!): BootstrapClientResult! @requiresSignIn
    " Import the accounts of a uniform-format export (BKMVDATA, and optionally its INI file) into a business: each account becomes a business, and missing sort codes are added. Nothing is imported when the file is invalid "
    importShaamFile(ownerId: ID!, bkmvdata: FileScalar!, ini: FileScalar): ImportShaamFileResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " input required to bootstrap a new client business and its initial owner "
  input BootstrapClientInput {
    businessName: String!
    " The business's tax or company registration number, stored as its VAT number "
    governmentId: String!
    " The date the business started (registered or established) "
    registrationDate: TimelessDate!
    countryCode: String!
    locality: String
    " Accepted only when it equals registrationDate "
    dateEstablished: TimelessDate
      @deprecated(reason: "A business has one start date: use registrationDate")
    initialAccounterYear: Int
    ownerEmail: String!
    ownerRole: String!
    " The open workspace request this tenant answers (see adminWorkspaceRequests). The owner email must be its requester's. Creating the tenant approves the request and links it to the new business, and the requester finds the invitation on their welcome screen "
    workspaceRequestId: UUID
  }

  " Result returned after bootstrapping, including business, invitation token, and admin context. "
  type BootstrapClientResult {
    id: ID!
    business: Business!
    " the secret part of the owner's invitation link, /accept-invitation/<token> "
    invitationToken: String!
    " whether the owner was emailed the invitation; when not, its link has to be passed on by hand "
    invitationEmailSent: Boolean!
    adminContext: AdminContextInfo!
  }

  " A tenant: an admin-managed business with its own members, as a super-admin sees it "
  type AdminTenant {
    id: UUID!
    name: String!
    " ISO 3166-1 alpha-3 country code of the business "
    countryCode: String
    " The date the business was registered "
    registrationDate: TimelessDate
    " When the tenant's business record was created "
    createdAt: DateTime!
    " Members who have signed in (pending invitees are not counted) "
    memberCount: Int!
    " Invitations not yet accepted and not yet expired "
    pendingInvitationCount: Int!
    " Whether the calling super-admin is a member, and can therefore switch to it "
    viewerIsMember: Boolean!
    " The most recent invitation to the tenant, usually its owner's "
    latestInvitation: AdminTenantInvitation
  }

  " An invitation to a tenant, as a super-admin sees it "
  type AdminTenantInvitation {
    id: UUID!
    email: String!
    roleId: String!
    status: AdminTenantInvitationStatus!
    createdAt: DateTime!
    expiresAt: DateTime!
  }

  " Where an invitation stands "
  enum AdminTenantInvitationStatus {
    PENDING
    ACCEPTED
    EXPIRED
  }

  " Result of importing a SHAAM uniform-format file pair "
  type ImportShaamFileResult {
    insertedSortCodesCount: Int!
    insertedBusinessesCount: Int!
  }
`;
