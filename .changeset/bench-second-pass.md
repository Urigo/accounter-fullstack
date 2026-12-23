---
---

The client load benchmark fails a timing only when a second pass of fresh loads finds it slower
again. Measured on CI's own history, one pass failed about 2.7% of pull requests that had nothing to find
(nearly always on blocking time); two passes that must agree fail about 0.05%.
