---
'@accounter/server': patch
'@accounter/client': patch
---

The annual tax computation treats securities expenses and foreign tax as the accountant does.
Trading fees and investment management are part of the capital gain or loss of securities sales,
and no longer lower other income such as deposit interest. Foreign tax withheld on foreign dividends
and bond interest is credited against the tax on that income, and the income it covers is kept out
of the capital loss offset. The tax report shows the credit on a new row,
`TaxReportYear.foreignTaxCredit`; `annualTaxExpense` stays before the credit.
