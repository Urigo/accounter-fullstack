---
'@accounter/modern-poalim-scraper': patch
'@accounter/scraper-app': patch
---

Otsar HaHayal: the shekel upload no longer fails when the bank sends null for a transaction's name,
customer name or reason. They are uploaded as empty text.
