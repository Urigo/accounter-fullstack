---
'@accounter/server': patch
---

A change to a trip expense now waits for the reads that tell which cached copies to forget, and
fails when one of them fails. Adding documents to a charge, and moving them in a merge, no longer
reads the documents of the charge first.
