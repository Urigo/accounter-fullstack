---
'@accounter/server': patch
---

Keep discussions when a document is deleted: `deleteDocument` moves the document's discussions to
its charge, labelled with the document they were on (`removed_item_label`), and the charge is then
kept even if the document was its last item. A document with no charge takes its discussions with
it only when `discussionsToDelete` matches their number; otherwise the delete is refused with
`DISCUSSIONS_TO_DELETE_MISMATCH` and the actual number. Either way it runs in one transaction, so a
refused delete changes nothing.
