---
'@accounter/client': patch
---

The Relay network layer reads `@defer` responses from GraphQL Yoga 6. It asks for the newer
incremental delivery format (`incrementalSpec=v0.2`) and hands Relay each deferred fragment whole
once it and all its pieces are complete, instead of the separate entries Yoga 6 sends for the parts
of a fragment inside an object already sent, which Relay dropped. Responses in the older format, as
GraphQL Yoga 5 sends them, pass through as before.
