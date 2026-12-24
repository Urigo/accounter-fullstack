---
'@accounter/mcp-server': minor
---

Take tokens of Accounter's own authorization server, and access tokens that people make on their
account page, besides those of Auth0. Set `AUTH_PUBLIC_URL` and `MCP_SERVER_SECRET` to turn it on;
`AUTH0_ISSUER_URL` and `AUTH0_AUDIENCE` are now needed only for tokens of Auth0. An assistant that
was disconnected is asked to sign in again, and someone who belongs to no business can connect and
is told that there is nothing to read.
