---
'@accounter/server': patch
'@accounter/client': patch
---

The payroll of a month is attached to its salary charge only after the earlier months of the tax
year.

A salary charge with no salary records gets the payroll of its month when its ledger is stored. That
payroll is calculated from the earlier months of the year, and nothing checked that they were there:
with two months not attached yet, the later one could be finalized with year-to-date amounts that
leave the earlier one out.

- `regenerateLedgerRecords` generates the salary charges that have no salary records one at a time,
  oldest month first. The answers keep the order the charges were asked for.
- A month is not attached while one of its workers has no payslip or salary record of an earlier
  month of the year that they were employed in, or when such a month was stored only after its run
  was approved or a later month was finalized. `SalaryCharge.calculatedPayroll` has a new status for
  it, `EARLIER_MONTH_MISSING`, with a reason that names the month. Regenerating a charge that the
  payroll pays exactly answers the same reason and stores nothing.
- `payrollAudit` finds finalized payslips whose year-to-date amounts leave out an earlier month
  (`YTD_MONTH_MISSING`). It changes nothing.
