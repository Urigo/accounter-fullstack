---
'@accounter/client': patch
---

Pass the admin business registration date (`yyyy-MM-dd` from the date input) through without
constructing a `Date` and re-formatting it in local time, do the same for contract start/end dates
in the modify-contract dialog, and display contract dates in the client's contracts section via
`formatTimelessDate` (sorting by ISO day), so a negative-offset timezone no longer shows or saves the
previous day.
