import { gql } from 'graphql-modules';

export default gql`
  " Authentication directive: requires user to be authenticated "
  directive @requiresAuth on FIELD_DEFINITION
  " Only for a person who is signed in themself, member of a business or not. Refuses programs, whatever role they have: API keys, access tokens and AI assistants "
  directive @requiresSignIn on FIELD_DEFINITION
  " Role-based authorization: requires user to have specific role "
  directive @requiresRole(role: String!) on FIELD_DEFINITION
  " Role-based authorization: requires user to have any of the specified roles "
  directive @requiresAnyRole(roles: [String!]!) on FIELD_DEFINITION

  extend type Query {
    " API keys of the current business that have not been revoked, newest first. Only metadata is returned: the key itself is shown once, by generateApiKey "
    listApiKeys: [ApiKey!]! @requiresRole(role: "business_owner")
    " Users who are members of the current business, with the role each holds, newest first "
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
    " Invite a person to the current business with a role, and email them the invitation, valid for 7 days. When emailSent is false, give them the link /accept-invitation/<token> yourself: the token is returned only here "
    createInvitation(
      email: String!
      roleId: String!
      " true to invite again somebody who was removed from the business. Without it, an address that such a person still signs in with is refused with the code REMOVED_MEMBER: if somebody else has the address now, both of them could accept the invitation "
      inviteRemovedMember: Boolean
    ): InvitationPayload! @requiresSignIn @requiresRole(role: "business_owner")
    " Join the business that invited the caller, with the token of the invitation link. The caller's verified email must be the invited one "
    acceptInvitation(token: String!): AcceptInvitationPayload! @requiresSignIn
    " claim an invitation listed on viewer.pendingInvitations, for a caller who does not have the emailed token; authorized by the caller's verified email matching the invitation's "
    claimInvitation(invitationId: UUID!): AcceptInvitationPayload! @requiresSignIn
    " Create an API key for a program that works for the current business, such as the bank scraper. The key is returned this once "
    generateApiKey(
      " a label to recognise the key by "
      name: String!
      " what the key may do: scraper, gmail_listener or netsuite_bank_feed "
      roleId: String!
      " in how many days the key stops working, 1 to 730 "
      expiresInDays: Int = 365
    ): GenerateApiKeyPayload! @requiresSignIn @requiresRole(role: "business_owner")
    " Revoke an API key of the current business. It stops working at once. False when there is no such key "
    revokeApiKey(id: ID!): Boolean! @requiresSignIn @requiresRole(role: "business_owner")
    " Give a member of the current business another role: business_owner, accountant or employee. Owners cannot change their own, so a business always keeps one. Null when the user is not a member "
    changeBusinessUserRole(userId: ID!, roleId: String!): BusinessUser
      @requiresSignIn
      @requiresRole(role: "business_owner")
    " Remove a member from the current business. They keep their account and their other businesses. False when the user is not a member "
    removeBusinessUser(userId: ID!): Boolean! @requiresSignIn @requiresRole(role: "business_owner")
    " Take back an invitation to the current business that was not accepted yet. False when there is no such invitation "
    revokeInvitation(id: ID!): Boolean! @requiresSignIn @requiresRole(role: "business_owner")
  }

  " Invitation payload returned after creating an invitation (includes the one-time token) "
  type InvitationPayload {
    id: ID!
    email: String!
    roleId: String!
    expiresAt: DateTime!
    " the secret part of the link /accept-invitation/<token> "
    token: String!
    " whether the invitation was emailed; when not, its link has to be passed on by hand "
    emailSent: Boolean!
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
    " when the invitation was emailed; null when it was not, and its link has to be passed on by hand "
    emailSentAt: DateTime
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
    " the last characters of the key, to tell keys apart; null for a key generated before these were kept "
    hint: String
    " when the key last authenticated a request, refreshed at most once an hour; null when never used "
    lastUsedAt: DateTime
    " when the key was generated "
    createdAt: DateTime!
    " when the key stops working, or stopped; null for a key generated before keys had to expire "
    expiresAt: DateTime
  }

  " Business user member of a tenant "
  type BusinessUser {
    " the user's id; pass it to changeBusinessUserRole and removeBusinessUser "
    id: ID!
    " the email the user signs in with, else the one they were invited with; an empty string when neither is known "
    email: String!
    " the name the user's sign-in gave; null when not available "
    name: String
    " the role the user holds in the business "
    roleId: String!
    " when the membership record was created "
    createdAt: DateTime!
  }
`;
