---
'@accounter/mcp-server': patch
---

Lower the default page size of `accounter_search_charges` from 100 to 25 rows so a normal call
stays within the 60 KB tool-result budget even for long Hebrew descriptions, instead of returning
a `payload_size`-truncated page that forces the caller to retry with a smaller page size. Callers
can still request up to 500 rows explicitly.
