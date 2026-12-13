---
'@accounter/client': patch
---

Annual audit: the links in the steps are now built from `ROUTES` with the audited year, and a link
whose screen doesn't exist yet (973, 901א, the dividend report, the tax-expense comparison, signing
and filing) is shown disabled with a "Not available yet" hint instead of leading to the 404 page.
Adds `ROUTES.REPORTS.FORM_901A(year)`; its screen comes later.
