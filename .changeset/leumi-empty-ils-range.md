---
'@accounter/modern-poalim-scraper': patch
---

Leumi shekel transactions no longer fail for a date range with no booked transactions, where the
bank sends `null` instead of an empty list.
