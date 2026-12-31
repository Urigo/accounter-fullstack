---
'@accounter/server': patch
---

Green Invoice document and client reads by id now go out a few at a time and are retried when Green
Invoice answers HTTP 429, so the Documents page no longer fails with "Error fetching original
document" when a page of issued documents is loaded. A read that still fails now fails only its own
row instead of every row of the batch.
