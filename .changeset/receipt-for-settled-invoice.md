---
'@accounter/server': patch
---

A receipt for a charge's later payment names the invoice it settles ("Receipt for Tax Invoice N")
and links to it, as the first receipt did. The first receipt closes the invoice, so the draft for
the next payment used to fall back to the client's default remark and link to nothing.
