---
'@accounter/server': patch
---

Read the Otsar Hahayal and Bank Leumi raw transaction tables through the request's
multi-business scope, as every other tenant table already is. They still read through the single
write-target business, so a request spanning several businesses silently saw these rows for one of
them only. Updates and deletes stay limited to the write target. The Otsar Hahayal ingestion's
duplicate lookups now also filter on the uploading business, and a catalog test fails when a new
`tenant_isolation` policy reads through the single business without being listed as
single-business by design.
