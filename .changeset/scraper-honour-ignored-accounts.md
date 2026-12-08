---
'@accounter/scraper-app': patch
---

Accounts ignored in the Accounts tab are skipped for every source. Before, only Otsar HaHayal, Leumi
and Payoneer skipped them: Poalim read and uploaded an ignored account anyway (so an ignored
account whose data failed validation failed the run), and Isracard, Amex, Cal, Max and Discount
uploaded its transactions. Poalim now doesn't read an ignored account at all; the card sources,
which read every card in one call, drop an ignored card's transactions before uploading.
