---
'@accounter/server': patch
---

Replace `node-cache` with a small expiring map. The countries, VAT, depreciation-category and company-registry caches keep their expiry times, and no longer deep-copy a value on every read.
