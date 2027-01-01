---
'@accounter/email-ingestion-gateway': patch
---

Hash the source email body HTML (not the Chromium-rendered PDF bytes, which carry the render time)
for the `body.pdf` document hash, so redelivering the same email no longer produces a new hash that
bypasses document dedup.
