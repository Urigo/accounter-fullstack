---
'@accounter/server': patch
---

URL document uploads now stream the response body and stop at the 25 MB cap, so a chunked
response with no `Content-Length` no longer grows in memory until the fetch times out. Refused
responses and redirect hops now cancel their unread bodies, and every fetch aborts its request when
it finishes, so their connections are released at once instead of at garbage collection.
