---
'@accounter/server': patch
---

All Charges and other charge lists load faster: the businesses' suggestion phrases and rules are
read and sorted once per request, not again for every transaction without a counterparty. The
suggestions themselves do not change.
