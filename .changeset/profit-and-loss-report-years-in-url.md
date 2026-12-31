---
'@accounter/client': patch
---

The profit and loss report keeps its report year and reference years in the URL
(`/reports/profit-and-loss?year=2024&referenceYear=2022&referenceYear=2023`), like the tax report,
so a report can be shared, reloaded or linked to with its years already selected. Links to the old
`/reports/profit-and-loss/:year` form redirect to the new one.
