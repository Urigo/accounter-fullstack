---
'@accounter/mcp-server': minor
---

Take tokens of Accounter's own authorization server, and access tokens that people make on their
account page. Needs `AUTH_PUBLIC_URL` and `MCP_SERVER_SECRET`. An assistant that was disconnected is
asked to sign in again, and someone who belongs to no business can connect and is told that there is
nothing to read.
