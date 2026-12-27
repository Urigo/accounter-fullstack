---
'@accounter/server': patch
'@accounter/client': patch
---

Follow-ups to reporting excess expenses on line 110 of form 6111 and in code 072 of form 1214:

- Form 6111: a manual amount on line 190 that was entered while the excess expenses were still part
  of that line now counts them twice. While taxable income (line 500) is off the tax computation
  for it, the report warns about it and says to enter line 190 again without them.
- Form 6111: rounding line 110 no longer moves a shekel into the deductions (line 200). Lines 110
  and 190 together are what line 190 alone was, and the totals (370, 400, 500) are unchanged.
- Business trips whose excess expenses are missing from the tax computation are now named in a
  warning on the tax report, form 6111 and form 1214: a trip whose summary reports a problem, and a
  trip with no attendee dates (which is in no tax year) that has ledger records in the year.
  `TaxReportYear` has a new `warnings` field; the tax report screen shows it and the Excel export
  lists it on a sheet of its own.
- Form 1214: an override of code 072 that differs from the computed amount is noted, so a 0 typed
  before the code was computed does not hide what the books hold.
- Form 1214: a warning when code 014 says that the advances on excess expenses (012) are greater
  than the excess expenses (072) and the report's amounts say otherwise.
