---
'@accounter/client': patch
---

Business and tax category pages opened on a tab (`?tab=charges`, `ledger`, `balance`, and on a
business `transactions` and `documents`) start that tab's data from the route loader, beside the
page query, instead of after the page has rendered.
