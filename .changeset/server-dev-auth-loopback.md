---
'@accounter/server': patch
---

With `ALLOW_DEV_AUTH=1` the server listens on 127.0.0.1 only. Under dev auth a request needs nothing
but a business user's id in `X-Dev-Auth`, so it no longer accepts connections from the rest of the
network.
