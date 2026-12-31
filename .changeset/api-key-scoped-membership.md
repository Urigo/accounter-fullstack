---
'@accounter/server': patch
---

Generating an API key no longer fails with `API_KEY_GENERATION_FAILED` for users whose account has a
different local user id in each business. When the business scope selects a business, the request
now acts as the user's membership in that business (its user id and role), not the most recently
updated one. API key errors now say why they failed, and the original error is logged.
