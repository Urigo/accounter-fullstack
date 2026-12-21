---
'@accounter/shaam-uniform-format-generator': patch
'@accounter/shaam6111-generator': patch
'@accounter/pcn874-generator': patch
---

Fix SHAAM uniform-format round-trips: accept signed negative amounts on C100 and D120 (credit
notes), count Z900 itself in the Z900 total-records cross-validation, and declare `tslib` as a
runtime dependency for the packages whose CJS output imports it.
