---
'@accounter/server': patch
'@accounter/client': patch
---

The next payslip makes up for a month that was stored after a later month was finalized.

Income tax, credit points and the ceilings on tax-free deposits add up over the tax year. When July
was finalized without June, a June stored afterwards stayed out of every later payslip: the year
ended with the wrong income tax, and each month left had to be finalized by hand.

- A payslip now counts every stored month of its tax year, also one that the payslip before it left
  out. The tax year ends as if the month had been counted in time. Finalized payslips do not change,
  and the correction needs no approval of its own.
- The payslip names the month it makes up for, in its warnings and on the printed payslip, because
  its income tax can be far from a regular month's. The payroll run page says so before the month is
  approved.
- Such a month is attached to its salary charge by itself again, as any month is whose payroll pays
  what the charge paid.
- `payrollAudit` names the later payslip that makes up for one with an incomplete year
  (`YTD_MONTH_MISSING`), and warns while there is none. It no longer reports the wrong tax of that
  payslip on the one that corrects it.
- `PayrollPreview.lateMonths` replaces `incompletePayslips`: the months that the payslips make up
  for, in place of the payslips that left them out. `incompletePayslips` is deprecated and always
  empty.

A month that paid nothing no longer counts among the months a bonus is spread over for Bituach
Leumi, as its rules say, whenever it was stored. A salary record with neither pay nor deposits no
longer changes how much of the employer's deposits is taxed.
