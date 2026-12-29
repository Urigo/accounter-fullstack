---
'@accounter/server': patch
'@accounter/client': patch
---

The payroll run page says when a month's year-to-date amounts leave out an earlier month of the tax
year.

Income tax and credit points add up over the tax year, and finalizing a month keeps its year-to-date
amounts for good. A run could be created, approved and finalized by hand with an earlier month
missing, and nothing on the page said so.

- The page names the months that have no payslip or salary record, and the workers when others have
  the month, and says what to do: generate the ledgers of the earlier salary charges or enter the
  missing salary records, then recalculate the run. When the amounts continue from finalized
  payslips that already leave a month out, it names those. Approving and finalizing are not held
  back.
- It also says that a run is out of date when an earlier month was stored after the run was
  calculated. Until now it compared only the month's gross, which stays the same.
- When the preview of a stored run fails to load, the page says so. These warnings come from the
  preview, and until now they were just absent.
- `PayrollPreview` has two new fields for it, `missingMonths` and `incompletePayslips`.
