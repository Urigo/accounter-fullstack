---
'@accounter/client': patch
---

Business and tax category pages start sooner and send fewer requests:

- The loaders import only the page's query, and start the screen's code alongside it.
- The page query waits for the sign-in token instead of going out without one and being sent again.
- The user context is read from the root route, at the same time as the page, instead of after it.
- Lists that rarely change (countries, businesses, tags, tax categories, sort codes and the business's
  year range) are kept for five minutes and cleared by any mutation; the transaction counterparty
  picker reads all businesses only when it is shown.
- The Ledger and Balance tab prefetch reads the year range as well, so a click sends nothing.
- The Charges tab and the Charts tab load their code when they are opened or prefetched, not with
  the page.
- The user provider takes a user context that is already there on its first render.
