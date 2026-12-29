---
'@accounter/server': patch
'@accounter/client': patch
---

The 6111 report warns about an account it cannot place (no IRS code, or a code that is not a 6111
line) that has amounts in the year, even when the year brings it back to zero at year end, as with
an opening balance of -1,000 and +1,000 in the year. The year's profit and loss leaves those amounts
out, and the report used to raise no warning. The report and annual audit step 5a now apply the
same rule. The new warnings have Hebrew text.
