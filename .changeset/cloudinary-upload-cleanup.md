---
'@accounter/server': patch
---

Every operation that uploads a document file to Cloudinary now stores its rows in one database
transaction, and deletes the uploaded file when it does not complete: when OCR or a lookup running
alongside the upload fails, when the transaction rolls back, or, for v2 email ingestion, when the
email turns out to be a duplicate or its grant is rejected. This covers app uploads (single and
batch, from files, URLs and Google Drive), email ingestion (legacy and v2 gateway), Green Invoice
(sync and issuing) and Deel. Green Invoice previously wrote the charge, the document and its
issued-document record as separate commits; they now commit together, with the closing of linked
documents when a document is issued. A file that cannot be deleted is logged as orphaned. When v2
email ingestion loses its connection while committing, so the documents may have been stored, their
files are kept and logged as possibly orphaned instead of being deleted.
A file an agent uploaded to storage itself and then attaches by its URL is never deleted when the
attach fails: it is the agent's, and can be attached again.
