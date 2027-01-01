---
'@accounter/client': patch
---

The dialog that fills a salary charge from a payroll run warns before an approved run is finalized,
as the month's payroll page does.

Finalizing keeps a month's amounts for good. The payroll page says when the year-to-date amounts
leave out an earlier month of the tax year, and when the run is out of date. An owner who finalizes
from the salary charge's menu does not pass through that page, and the dialog said nothing.

- For an approved run the dialog now says which of the two it is, in short, with a link to the
  payroll page for the details. Finalizing is not held back.
- When the preview it is checked against fails to load, the dialog says so.
