---
'@accounter/server': minor
'@accounter/mcp-server': minor
---

AI assistants can now read a document's file. The new `documentFilePages` query returns the pages of
a stored PDF, scan or photo as pictures, a few at a time, and the MCP server hands every picture in
a query result to the assistant as an image instead of as text. An assistant can now see what the
document's fields do not hold, such as the nights and meals of a hotel invoice.
