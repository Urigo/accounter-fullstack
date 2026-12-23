---
'@accounter/server': patch
---

Store empty Deel invoice `due_date` / `paid_at` values as `NULL`: a migration drops `NOT NULL` on
both columns, the converter nullifies empty strings, and the invoice-change comparison handles a
stored invoice that has no payment date yet.
