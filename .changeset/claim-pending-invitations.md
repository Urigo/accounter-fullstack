---
'@accounter/server': minor
'@accounter/client': minor
---

Let a user accept an invitation waiting for their verified email without the invitation link.

Signing in before opening the invitation link was a dead end. Invitation tokens are stored hashed, so
a listed invitation cannot be turned back into its link, and nothing sends the link: an operator
passes it on by hand. A user who lost it had to ask for a new invitation.

Server: `viewer.pendingInvitations` lists the unaccepted, unexpired invitations addressed to the
caller's verified email, and a new `claimInvitation(invitationId)` mutation accepts one. Where
`acceptInvitation` treats possession of the token as the proof, here the verified email is the only
proof: an unverified address is never listed or matched. Missing, expired, already-accepted and
wrong-recipient invitations all report the same error, which names no address, so the mutation
cannot be used to probe for invitation ids. The verified email comes from the access token when it
marks it verified, and otherwise from the Auth0 profile, as for `acceptInvitation`; `viewer` now
reads the profile for an unverified token email too, not only for a missing one. Both acceptance
paths share one tail (user linking, Auth0 placeholder cleanup, audit log), so they cannot drift
apart.

Client: `/welcome` lists the waiting invitations with one-click accept and returns to the app once
one is accepted. An invitee whose email is not verified is still sent to their invitation link.
