---
'@accounter/server': patch
'@accounter/client': patch
---

The tax report shows a subtotal row, "Adjusted Profit for Tax Purposes", above Taxable Income: the
profit before tax plus every adjustment, before the income taxed at the special rate is taken out.
`TaxReportYear` has a new `adjustedProfit` field for it.
