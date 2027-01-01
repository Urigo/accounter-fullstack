---
'@accounter/mcp-server': patch
---

Add instance and deploy identity to lifecycle logs and `/health`:

- `getDeployRelease()` resolves `RELEASE`, else `RENDER_GIT_COMMIT` (blanks ignored).
- The startup log and `GET /health` now include `release` when configured, so a running instance
  can be tied to its deploy's commit sha/tag.
- Shutdown logs (`shutdown signal received`, timeout warning, shutdown error and `shutdown
  complete`) now include `pid`, matching the startup log.
