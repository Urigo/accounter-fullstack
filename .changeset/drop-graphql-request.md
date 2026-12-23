---
'@accounter/scraper-app': patch
---

Call the Accounter server with `fetch` instead of `graphql-request`. Requests and responses are
unchanged, and the client's errors no longer carry the request's query and variables.
