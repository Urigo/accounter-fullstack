---
'@accounter/server': patch
---

When creating or changing an email alias or a sender tag rule fails unexpectedly, the response has
only the message and the code. The underlying error goes to the server log.
