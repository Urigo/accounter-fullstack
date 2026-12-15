---
'@accounter/server': patch
---

With `ALLOW_DEV_AUTH=1` the server listens on 127.0.0.1 only, and refuses (403) an `X-Dev-Auth`
request for a host that is not loopback, from an `Origin` that is not on a loopback host, or that
names a proxy (`Forwarded`, `X-Forwarded-*`, `X-Real-IP`, `Via` and the like). Under
dev auth a request needs nothing but a business user's id, so neither the rest of the network nor a
web page on another site (directly, or through DNS rebinding) can use it.
