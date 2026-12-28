---
'@accounter/server': minor
'@accounter/client': minor
---

Annual audit step 5a (sort codes and IRS codes) now takes its status from the books instead of a
manual mark. The new `annualAuditSortCodeChecks(ownerId, year)` query lists, with each account's
year and closing balance (debits minus credits):

- the businesses and tax categories in the year's ledger that have no sort code (these block the
  step);
- those with a sort code whose balance form 6111 cannot place: no IRS code, or one that is not a
  6111 line (a summary code or a typo). They block when the account has a closing balance or a year
  balance the report would file, including accounts with an opening balance and no postings in the
  year, and warn otherwise;
- postings to the admin context's default ("not categorised") tax category. A year or closing
  balance blocks; postings that net to zero warn. That category is never offered a sort code.

The step shows these lists, sets a missing sort code in place (from the audited year on, so the
reports of earlier years keep their classification) or links to each account and to the
default category's charges (by date and amount) and ledger, and keeps the accountant's manual
override with a note. The year must be 2000 to 2100, as for form 6111.

The 6111 report and the step share one rule set, exported from the 6111 helper: `reportIrsCodesAt`
(codes as classified in a tax year, with sort code defaults and the dividend category's
retained-earnings fallback), `reportPlacementProblem`, `unplacedReportBalances` and
`hasReportBalance`. The step reads each account's sort code and IRS code as classified in the
audited year. The report's own warnings are unchanged.
