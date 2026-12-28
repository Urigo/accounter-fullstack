---
'@accounter/client': minor
'@accounter/server': minor
---

A company asks for a workspace from inside the app. Someone who signed in and has no workspace
fills in a short form on the "No workspace yet" screen: the company's name and number, the banks and
cards it uses, and optionally its accountant. The request is stored with the address they signed in
with, shows as "Request received", and can be edited until it is answered. Super-admins see the open
requests in a **Requests** tab of the admin dashboard, with a count. Approving one opens the
create-tenant form filled from the request, and creating the tenant invites the person who asked:
the invitation appears on the same screen they sent the request from. Declining one takes an
optional reason, which the requester reads there before sending a new request. The landing page now
sends a company to create a login first, and keeps the email for anyone who would rather write.
