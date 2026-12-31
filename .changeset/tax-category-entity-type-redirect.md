---
'@accounter/client': patch
---

Fix tax category links that opened the business page and failed: a tax category id at
`/businesses/:id` now redirects to its tax category page, and a business id at
`/tax-categories/:id` redirects to the business page.
