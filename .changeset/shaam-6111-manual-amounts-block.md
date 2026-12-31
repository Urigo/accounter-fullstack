---
'@accounter/server': patch
'@accounter/client': patch
---

SHAAM 6111: manual tax-adjustment amounts that move taxable income (lines 400, 500) away from the
tax computation now block the file instead of only warning, line 510 follows the manual change of
line 500, and the file is refused whenever the report has a blocking issue of its own.
