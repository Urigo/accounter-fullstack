---
'@accounter/client': patch
---

The IRS code input no longer offers summary codes: the totals and subtotals of the SHAAM 6111
lists (e.g. 7000, 7100, 8888, 6666, 1000, 370, 500), which the report computes from other codes, so
no sort code, tax category or business should carry one. A summary code that is already assigned
stays visible in the input under its name, marked as not assignable, until it is changed.
