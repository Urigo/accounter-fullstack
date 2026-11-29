---
'@accounter/client': minor
---

Print the depreciation report as Tax Authority form 1342 (יא): a Hebrew, right-to-left HTML replica
of the official form on a landscape A4 page, rendered from the server's `form1342` model, with the
accountant's footer (column instructions, notes key, representative and generation stamp). The
table's header rows repeat on every printed page. A "Print form 1342 / PDF" button replaces the
screenshot-based PDF export on this report, and "Save as PDF" defaults to
`1342_depreciation_<year>`.
