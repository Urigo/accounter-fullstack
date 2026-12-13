---
---

Internal refactor, no behaviour change: the annual revenue report's SQL now returns the year's
revenue records in the local currency (ILS) with their customer and the customer's country, plus
each record's original amount and currency. The default foreign (USD) amounts are converted in
TypeScript instead of a hard-coded SQL `CASE`: fiat with the exchange-rates provider, crypto from the
latest stored rate (read-only, nothing is fetched or stored). The grouping by customer and country
moved into pure helpers, so form 901A can reuse `getAnnualRevenueRecords` and
`groupRevenueByCountry`. No release.
