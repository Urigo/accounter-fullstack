---
'@accounter/scraper-app': patch
---

Harden the local server perimeter:

- Listen on `127.0.0.1` by default; binding to another interface now requires an explicit `HOST`, and non-loopback hostnames must be named in `ALLOWED_HOSTS`.
- Reject requests and WebSocket upgrades with a foreign `Host` or `Origin`.
- Require the per-process token in `X-Scraper-Token` on `/api/*` (except `GET /api/token`) and as the first authenticated WebSocket message; `/healthz` stays open.
