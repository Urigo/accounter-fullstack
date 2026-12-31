---
'@accounter/client': patch
---

Hosted builds call the API at `api.accounter.tax` and `api-staging.accounter.tax` instead of the
hosting provider's addresses, so the API can move without a new client build. `GRAPHQL_URL` still
overrides both.
