---
'@accounter/server': minor
'@accounter/client': patch
---

**A read-only role, `demo_viewer`.** A member with this role reads what an accountant reads and
changes nothing. The server refuses it in two places: every mutation operation is refused before it
executes, with the error code `READ_ONLY_ROLE`, and the member's database transactions are
`READ ONLY`, so Postgres refuses a write that a query would make. The queries that store something
on the way skip that step for the member: opening a charge does not generate its ledger, the VAT
file is not saved on first read, and a crypto rate or a security price that is not stored is not
fetched. The role cannot be granted through the application (an invitation, an API key or a new
tenant's owner role); a membership with it is written by a seed. Nothing signs anyone in with it
yet. The client gains the Hebrew of the new refusals.
