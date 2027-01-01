---
'@accounter/server': patch
---

Normalize Deel's independent-contractor placeholder contract ID (`-261`) to null in the shared
Zod `contract_id` schema, so invoices and payment breakdowns both expose null for it; other
negative values are kept as Deel sends them.
