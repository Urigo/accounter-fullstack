---
'@accounter/server': patch
---

Give every Deel API request a 30s timeout that also covers reading the body, and retry transient
failures (network errors, timeouts, 429 and 5xx) up to 3 attempts with backoff that honours
`Retry-After`. Errors name the endpoint and HTTP status and never include the response body or
Deel response values.
