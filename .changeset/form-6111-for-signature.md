---
'@accounter/tax-form-pdf': minor
'@accounter/shaam6111-generator': minor
'@accounter/opcn1214-generator': patch
'@accounter/client': patch
---

`@accounter/shaam6111-generator/official-form` fills in the tax authority's own form 6111 (2024, 2025)
from a transmission file. A filled form now lists what is on its continuation sheets (`continued`),
and Latin text is measured as wide as it is drawn, so it cannot come out wider than its box.
