---
'@accounter/modern-poalim-scraper': minor
'@accounter/scraper-app': patch
---

Isracard and Amex: one odd value no longer costs a login its whole month, and a scrape stops when the
site refuses more requests.

- `getMonthTransactions` checks a month card by card. A card with something unexpected among its
  transactions is left out of `data` and listed in the new `unreadCards`; the other cards stay. An
  unexpected total is only reported. Such a month has `isValid: false` together with its `data`.
- `errors` are now readable lines, as Poalim's are, instead of zod issues. They name the field inside
  the card, what was expected and, for a code, what came. They used to say only
  `CardsTransactionsListBean.Index1: Invalid input`. A card holder's ID number is not shown.
- `currentPaymentCurrency`, what a purchase abroad was made in, takes any three-letter code.
- The error of a refused request has the bank's HTTP `status`.
- scraper-app uploads the cards that could be read and warns about each that was left out, unless the
  user chose not to scrape it. At the first HTTP 429 it stops, keeps what it read, and names the
  months that are left. It used to ask for every remaining month.
- The number of transactions that scraper-app shows for a month includes purchases abroad that come
  in one group with purchases in Israel.
