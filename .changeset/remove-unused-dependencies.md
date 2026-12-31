---
'@accounter/server': patch
'@accounter/client': patch
---

Remove dependencies that nothing imports: `basic-auth`, `bcrypt`, `inline-css`, `json-bigint-patch`,
`@whatwg-node/fetch` and `@whatwg-node/promise-helpers` from the server, and `autoprefixer` from the
client. No behaviour changes.
