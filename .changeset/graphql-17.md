---
'@accounter/client': patch
'@accounter/green-invoice-graphql': minor
'@accounter/server': patch
---

Move to graphql 17. Responses are the same; the wording of some validation and variable errors is
graphql 17's (for example `Argument "Query.node(id:)" of type "ID!" is required, but it was not
provided.`). `@accounter/green-invoice-graphql` now depends on graphql 17.1.0.
