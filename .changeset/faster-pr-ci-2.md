---
---

Faster pull request CI: the server test shards are split by recorded file durations, node_modules is
restored from a cache when no dependency changed, and the load benchmark reuses a base client built
once per commit on main.
