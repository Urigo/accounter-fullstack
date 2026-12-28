---
'@accounter/mcp-server': patch
---

Name the protected resource `<origin>/mcp` in the RFC 9728 metadata, serve the document at
`/.well-known/oauth-protected-resource/mcp` (keeping the root path as an alias), and point the 401
`resource_metadata` challenge at the path-suffixed URL.
