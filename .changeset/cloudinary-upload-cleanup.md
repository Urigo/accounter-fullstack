---
'@accounter/server': patch
---

Every operation that uploads a document file to Cloudinary now stores its rows in one database
transaction, and deletes the uploaded file when it does not complete: when OCR or a lookup running
alongside the upload fails, when the transaction rolls back, or, for v2 email ingestion, when the
email turns out to be a duplicate or its grant is rejected. This covers app uploads (single and
batch, from files, URLs and Google Drive), email ingestion (legacy and v2 gateway), Green Invoice
(sync and issuing), Deel and employee expense receipts. Green Invoice previously wrote the charge, the document and its
issued-document record as separate commits; they now commit together, with the closing of linked
documents when a document is issued. A file that cannot be deleted is logged as orphaned.

When the database connection is lost while a transaction is committing, the transaction may have been
saved. The database client now says so with its own error, `TRANSACTION_OUTCOME_UNKNOWN` ("The
connection to the database was lost while the transaction was being committed, so it may or may not
have been saved."), instead of `TRANSACTION_NOT_COMMITTED`, which still means that nothing was saved.
In that case, in every upload path, the files are kept and logged as possibly orphaned rather than
deleted. A file an agent uploaded to storage itself and then attaches by its URL is never deleted when
the attach fails: it is the agent's, and can be attached again.

When a document is issued in Green Invoice but cannot be saved in Accounter, the error now says so,
and asks the user to sync the documents from Green Invoice rather than issue the document again. A
document added from Green Invoice (synced or issued) now sends an approved charge back for review, in
the same transaction.
