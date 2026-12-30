---
'@accounter/server': patch
---

Merging a business the database refuses to delete (for example one the admin settings still name)
now only fails the merge. The merge also started the delete a second time without waiting for it,
and that unhandled failure shut the server down. Generating businesses out of transactions waits for
its transaction updates too, and reports their failure.
