---
'@accounter/client': patch
'@accounter/server': patch
---

The landing page shows the app itself: All Charges with a charge open under the hero, the monthly
VAT report in the tax forms section, a payroll month in the payroll section and a customer's page
under the feature list. Each picture is in the page's language and theme, loads when it is reached,
and says that the books in it belong to a demo company.

The demo seed now loads that company: a year of invented books for a small software company, with
customers in three currencies, suppliers, a credit card, four employees with a payroll run for every
month, VAT payments that match each month's documents, and a few charges left to fix.
`yarn workspace @accounter/client screenshots` retakes the pictures from it.
