---
'@accounter/modern-poalim-scraper': minor
---

A bank's failed response now stops the call with a clear error, instead of passing for a response
with no transactions:

- Hapoalim, Discount, Isracard, Amex, Max, Cal and Otsar Hahayal check the HTTP status of every
  in-page request, and name the request and the status in the error. A web page in place of data
  says that the session may have expired, instead of `Unexpected token '<'`.
- Cal: `getMonthTransactions` throws with the reason when Cal refuses the request, where it returned
  an empty list. `getTransactions` throws when one of the cards cannot be read, where it logged the
  failure and left that card out.
