---
'@accounter/client': patch
---

The business page sends its requests sooner on a cold load. The tab named in the URL starts its
data with the user context this browser read last, instead of waiting for a new one. The Contact
and Config tabs start their lookup lists (countries; tags, tax categories and, in a single-business
scope, sort codes) beside the page query. `index.html` preconnects to the GraphQL API and Auth0.
