---
'@accounter/mcp-server': patch
---

Add configurable minimum log level and make unknown routes a single low-level line:

- New optional `MCP_LOG_LEVEL` (`debug` | `info` | `warn` | `error`, default `info`) filters
  structured log entries below the configured level.
- Requests to unknown paths/methods now emit one `debug` line (`unknown route`, status 404) instead
  of the usual start + completion info pair; at the default `info` level they are not logged
  individually. Documented in `.env.template`, README configuration table and operations runbook.
