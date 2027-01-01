import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " the caller's own identity and provisioning state; null when the request carries no valid credentials "
    viewer: Viewer
  }

  " provisioning state of the calling identity; membership decides first, so a linked caller is ACTIVE also without an email address, and the other states describe why an unlinked caller cannot be matched to a business yet "
  enum ViewerStatus {
    " linked to at least one business; the app is usable "
    ACTIVE
    " not linked, and the account has no email address that is known to be the caller's, so it cannot be matched to an invitation "
    EMAIL_UNVERIFIED
    " not linked, with an email address; awaiting an invitation "
    NO_WORKSPACE
  }

  " the calling identity, exposing nothing beyond the caller's own credentials "
  type Viewer {
    " the caller's email address; null when none is known "
    email: String
    " whether that address was shown to be the caller's; false when there is none "
    emailVerified: Boolean!
    " whether the caller is linked to a business, and if not, why "
    status: ViewerStatus!
    " whether the caller is a platform super-admin, who may create new client tenants; false for a caller linked to no business "
    isSuperAdmin: Boolean!
    " from when on the caller cannot sign in without a second step, when they have not set one up yet; null when nothing is missing "
    secondStepDue: DateTime
    " whether an open invitation exists for an address of the caller; computed only for a caller linked to no business (false otherwise). True also when listing pendingInvitations failed, so the app can send the caller to their invitation link "
    hasPendingInvitation: Boolean!
    " unaccepted, unexpired invitations sent to an address of the caller, which the caller can claim with claimInvitation; computed only for a caller linked to no business, and always empty for one without an address "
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
