---
'@accounter/server': patch
'@accounter/client': patch
---

Fix the Annual Revenue report amounts. Revenue is now taken from the income side of the ledger, so
VAT is no longer included in domestic revenue, and it uses exactly the Profit & Loss "Revenue" line
(sort codes 800 and 810, ledger records by invoice date) so the report total equals P&L revenue.
Revenue that cannot be attributed to a single customer is no longer dropped: it is returned as
`unattributedRecords` and shown in an "Unattributed" group on the screen, and counted in the total.
The numbers shown on the Annual Revenue screen change accordingly.
