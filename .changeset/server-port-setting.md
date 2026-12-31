---
'@accounter/server': patch
---

The server's port is a setting: `SERVER_PORT` (default 4000). Deployments that leave it unset keep
listening on 4000. It lets several local servers run side by side.
