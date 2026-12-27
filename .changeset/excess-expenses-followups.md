---
'@accounter/server': patch
'@accounter/client': patch
---

Follow-ups to reporting excess expenses on line 110 of form 6111 and in code 072 of form 1214:

- Form 6111: a manual amount on line 190 that was entered while the excess expenses were still part
  of that line now counts them twice. The report warns about it and says to enter line 190 again
  without them.
- Form 6111: rounding line 110 no longer moves a shekel into the deductions (line 200). Lines 110
  and 190 together are what line 190 alone was.
- Business trips that could not be summarised in full (attendees, dates or expenses missing) add
  nothing to the excess expenses. The tax report, form 6111 and form 1214 now warn about them by
  name. `TaxReportYear` has a new `warnings` field, and the tax report screen shows it.
- Form 1214: an override of code 072 that differs from the computed amount is noted, so a 0 typed
  before the code was computed does not hide what the books hold.
- Form 1214: a warning when code 014 says that the advances on excess expenses (012) are greater
  than the excess expenses (072) and the report's amounts say otherwise.
