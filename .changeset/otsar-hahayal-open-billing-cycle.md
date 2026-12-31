---
'@accounter/scraper-app': patch
---

Otsar Hahayal credit cards: the scrape now also reads the billing month after the end of the date
range. The bank files a deal under the month it is debited in, so deals made since the last debit
(for example, one made on 1 December and debited on 2 January) were never fetched.
