---
'@accounter/server': patch
---

Continue #4868 on the charges surface for `DocumentsProvider`: clear the document-loaders'
caches **after** the write resolves, so a document read during a write cannot leave the pre-write
row cached.

- `updateDocument`, `fillDocumentFromOcr` and `deleteDocument` read the pre-write row (for its
  charge, creditor, debtor and file-hash keys), run the write, then clear both the pre-write and
  post-write keys (the update/OCR result row when returned) plus the by-id, allocation-status and
  `allDocumentsCache` caches. `updateDocument`'s fire-and-forget `invalidateById` call is gone.
- `insertDocuments` invalidates the affected charge/business loaders and clears the returned rows'
  keys only after the insert resolves.
- `replaceDocumentsChargeId` invalidates both charges after the move, loading the asserted
  charge's documents to clear their by-id entries.
