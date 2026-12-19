---
'@accounter/mcp-server': patch
---

Serve the OAuth protected-resource metadata document at the path-suffixed alias
`/.well-known/oauth-protected-resource/mcp` in addition to
`/.well-known/oauth-protected-resource`, so clients following RFC 9728's path-suffixed discovery for
the `/mcp` resource find the same document. The alias is disabled with `MCP_ENABLED=0` together
with the canonical route, and is documented in the README and operations runbook.
