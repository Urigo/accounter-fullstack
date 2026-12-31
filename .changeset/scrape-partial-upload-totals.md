---
'@accounter/scraper-app': patch
---

A card scrape that ends early still counts the months it already stored. Isracard, Amex, Cal and
Discount upload each month while the next is read, so when an upload fails, the scrape fails or an
account blocks it, the months before are already in Accounter: the task and the run's totals now
show them, where they showed none.
