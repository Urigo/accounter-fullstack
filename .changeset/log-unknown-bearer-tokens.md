---
'@accounter/server': patch
---

A bearer token that Accounter did not give out, or an assistant's token that did not come through
the MCP server, is written to the log as `credentials-refused`, with the address it came from. It was
refused before too, but only as a request without credentials.
