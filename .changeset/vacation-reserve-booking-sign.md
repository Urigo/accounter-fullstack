---
'@accounter/server': patch
---

The vacation reserve ledger entry now books by the sign of the change, like the recovery reserve:
an increase is Dr expense / Cr reserve, a decrease is Dr reserve / Cr expense, and an unchanged
reserve books no entry. Before, a decrease was booked as an increase of the same size.
