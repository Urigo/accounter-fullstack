---
'@accounter/server': patch
---

Drop `business_users.auth0_user_id`, with its index and the trigger that kept it in step with
`user_accounts`. A person's Auth0 id is on their account. Inserting a membership no longer creates the
account: insert the `user_accounts` row first.
