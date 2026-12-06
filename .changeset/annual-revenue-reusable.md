---
---

Internal refactor, no behaviour change: the annual revenue report's SQL now returns only ILS revenue
records with their customer and the customer's country. The default foreign (USD) amounts are
converted in TypeScript with the exchange-rates provider instead of a hard-coded SQL `CASE`, and the
grouping by customer and country moved into pure helpers, so form 901A can reuse
`getAnnualRevenueRecords` and `groupRevenueByCountry`. No release.
