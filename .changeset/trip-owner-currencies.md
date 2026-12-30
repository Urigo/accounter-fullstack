---
'@accounter/server': patch
'@accounter/client': patch
---

A business trip's summary is now converted with the currencies of the business that owns the trip.
It used the active business's, so a report for one business could lose the excess expenses of its
trips when the active business keeps its books in another currency. Forms 6111 and 1214 were
affected.

Form 973 now fills Part F from the books for any business the user can read, not only the active
one. `Report973BooksStatus.SKIPPED` and the issue `973.books.skipped` are gone.
