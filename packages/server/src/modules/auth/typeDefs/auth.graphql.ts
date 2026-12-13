import { gql } from 'graphql-modules';

export default gql`
  " Authentication directive: requires user to be authenticated "
  directive @requiresAuth on FIELD_DEFINITION
  " Role-based authorization: requires user to have specific role "
  directive @requiresRole(role: String!) on FIELD_DEFINITION
  " Role-based authorization: requires user to have any of the specified roles "
  directive @requiresAnyRole(roles: [String!]!) on FIELD_DEFINITION

  extend type Query {
    " API keys of the current business that have not been revoked, newest first. Only metadata is returned: the key itself is shown once, by generateApiKey "
    listApiKeys: [ApiKey!]! @requiresRole(role: "business_owner")
    " Users who are members of the current business, with the role each holds, newest first. Email and name are looked up in Auth0 for each user "
    listBusinessUsers: [BusinessUser!]! @requiresRole(role: "business_owner")
    " Invitations to the current business that were not accepted yet, newest first. Expired invitations are listed too; the one-time token is never returned "
    listInvitations: [Invitation!]! @requiresRole(role: "business_owner")
    " the authenticated caller's own business memberships: every business the caller belongs to and the role held in it "
    myMemberships: [MyBusinessMembership!]!
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " a single business the authenticated caller belongs to, with the role they hold in it "
  type MyBusinessMembership {
    " composite identity of the membership: the caller's user id combined with the business id "
    id: ID!
    " id of the business the caller is a member of "
    businessId: ID!
    " the role the caller holds in that business, e.g. business_owner or accountant "
    roleId: String!
    " display name of the business; null when the business is outside the business scope of the request "
    businessName: String
  }

  extend type Mutation {
    createInvitation(email: String!, roleId: String!): InvitationPayload!
      @requiresRole(role: "business_owner")
    acceptInvitation(token: String!): AcceptInvitationPayload!
    " claim an invitation listed on viewer.pendingInvitations, for a caller who does not have the emailed token; authorized by the caller's verified email matching the invitation's "
    claimInvitation(invitationId: UUID!): AcceptInvitationPayload!
    generateApiKey(name: String!, roleId: String!): GenerateApiKeyPayload!
      @requiresRole(role: "business_owner")
    revokeApiKey(id: ID!): Boolean! @requiresRole(role: "business_owner")
    removeBusinessUser(userId: ID!): Boolean! @requiresRole(role: "business_owner")
    revokeInvitation(id: ID!): Boolean! @requiresRole(role: "business_owner")
  }

  " Invitation payload returned after creating an invitation (includes the one-time token) "
  type InvitationPayload {
    id: ID!
    email: String!
    roleId: String!
    expiresAt: DateTime!
    token: String!
  }

  " Stored invitation state, as listed for management (never exposes the one-time token) "
  type Invitation {
    " pass it to revokeInvitation "
    id: ID!
    " email address of the invited user "
    email: String!
    " the role the invitation grants in the business "
    roleId: String!
    " when the invitation expires "
    expiresAt: DateTime!
  }

  " Result payload returned after accepting an invitation "
  type AcceptInvitationPayload {
    success: Boolean!
    businessId: ID!
    roleId: String!
  }

  " API key payload returned after generating a new API key "
  type GenerateApiKeyPayload {
    apiKey: String!
    record: ApiKey!
  }

  " API key metadata (plaintext key is never stored) "
  type ApiKey {
    " pass it to revokeApiKey "
    id: ID!
    " the label given when the key was generated "
    name: String!
    " the role requests authenticated with this key act under "
    roleId: String!
    " when the key last authenticated a request, refreshed at most once an hour; null when never used "
    lastUsedAt: DateTime
    " when the key was generated "
    createdAt: DateTime!
  }

  " Business user member of a tenant "
  type BusinessUser {
    " the user's id; pass it to removeBusinessUser "
    id: ID!
    " email from Auth0, else the email the user was invited with; an empty string when neither is known "
    email: String!
    " display name from Auth0; null when not available "
    name: String
    " the role the user holds in the business "
    roleId: String!
    " when the membership record was created "
    createdAt: DateTime!
  }
`;
