---
'@accounter/mcp-server': patch
---

Local dev-auth mode: refuse (403) any `/mcp` request whose `Origin` is not `MCP_PUBLIC_BASE_URL`, so
a web page open in the developer's browser cannot call tools as the configured user through a
cross-site `text/plain` POST or DNS rebinding. Also stop accepting subdomains of `localhost` as
loopback hosts, since Node resolves them through the system resolver rather than mapping them to
loopback.
