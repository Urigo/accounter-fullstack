---
'@accounter/server': patch
'@accounter/client': patch
---

A business trip that crosses 31 December now counts in the tax computation of both years. Until now
such a trip was in neither year, so its excess expenses were missing from the tax report, form 6111
(line 110) and form 1214 (code 072). The ceilings are applied to the whole trip, as before, and the
trip's excess is divided between the two years by the trip's days in each, counted per attendee.

A year whose ledger is locked keeps the amount it was reported with: its part of such a trip is not
added, and the three reports warn with the amount and the trips' names.
