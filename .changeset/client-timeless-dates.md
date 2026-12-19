---
'@accounter/client': patch
---

Pass the admin business registration date (`yyyy-MM-dd` from the date input) through without
constructing a `Date` and re-formatting it in local time, and display contract start/end dates via
`formatTimelessDate` (and sort them by their ISO day), so a negative-offset timezone no longer shows
or saves the previous day.
