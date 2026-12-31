---
'@accounter/client': patch
'@accounter/server': patch
---

The VAT monthly report reads and saves through Relay alone: one page query with a co-located fragment
per part, the All Charges rows for its charge lists, and Relay mutations for every edit its rows,
header and batch actions make. The route loader starts the report's query beside the screen's code.
`VatReportRecord` gains `id` and `charge`, so its records have a store identity of their own and an
accountant status edit shows on every row of the charge without a request.
