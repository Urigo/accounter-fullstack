---
'@accounter/client': patch
---

The tax report keeps its report year and reference years in the URL
(`/reports/tax?year=2024&referenceYear=2022&referenceYear=2023`), so a report can be shared,
reloaded or linked to with its years already selected. Links to the old `/reports/tax/:year` form
redirect to the new one.
