---
'@accounter/client': patch
'@accounter/server': patch
---

VAT monthly report: the month in the URL with previous and next buttons, a filing status with the
charges to fix first and a "Generate PCN874 file" button, search and an "only not approved" switch
across every list, and business trips and the other charges fetched only when their section opens.
The other charges come in three groups by approval and ledger (`differentMonthDoc(group:)`,
`differentMonthDocGroups`), and the report computes only the parts a query asks for.
