---
'@accounter/server': patch
---

An Auth0 user now has one local user id in every business they belong to. A new `user_accounts`
table holds that id (unique per Auth0 user), and every membership references it. The migration
merges the ids of users who had a different one per business, and repoints invitations, audit logs,
permission overrides and dynamic report authors, approvals and comments to the merged id. Accepting
two invitations at once no longer creates two ids for a new user.
