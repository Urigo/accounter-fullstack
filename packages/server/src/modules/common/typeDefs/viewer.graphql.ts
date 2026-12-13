import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " the caller's own identity and provisioning state; null when the request carries no valid credentials "
    viewer: Viewer
  }

  " provisioning state of the calling identity; membership decides first, so a linked caller is ACTIVE regardless of email verification, and the other states describe why an unlinked caller cannot be matched to a business yet "
  enum ViewerStatus {
    " linked to at least one business; the app is usable "
    ACTIVE
    " not linked, and the email address is unverified — so it cannot be matched to an invitation "
    EMAIL_UNVERIFIED
    " not linked, with a verified email; awaiting an invitation "
    NO_WORKSPACE
  }

  " the calling identity, exposing nothing beyond the caller's own credentials " # eslint-disable-next-line @graphql-eslint/strict-id-in-types -- identity of the caller; has no addressable id
  type Viewer {
    " the caller's email address; null when none is known "
    email: String
    " whether the identity provider has verified that email address "
    emailVerified: Boolean!
    " whether the caller is linked to a business, and if not, why "
    status: ViewerStatus!
    " whether the caller is a platform super-admin, who may create new client tenants; false for a caller linked to no business "
    isSuperAdmin: Boolean!
    " whether an open invitation exists for the caller's own email; computed only for a caller linked to no business (false otherwise). True also for an unverified email, where pendingInvitations stays empty, so the app can send the caller to their invitation link "
    hasPendingInvitation: Boolean!
    " unaccepted, unexpired invitations addressed to the caller's verified email, which the caller can claim with claimInvitation; computed only for a caller linked to no business, and always empty when the email is unverified "
    pendingInvitations: [PendingInvitation!]!
  }

  " an invitation waiting to be claimed by the calling identity "
  type PendingInvitation {
    id: UUID!
    businessId: UUID!
    businessName: String
    roleId: String!
    expiresAt: DateTime!
  }
`;
