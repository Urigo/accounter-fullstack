---
'@accounter/modern-poalim-scraper': patch
'@accounter/scraper-app': patch
'@accounter/server': patch
'@accounter/mcp-server': patch
---

Poalim securities scrapes accept TASE-listed holdings: 6-digit security numbers, the "מניות" and
"תעודות סל מניתיות" groups, non-tradable securities, full fund names over 30 characters, and the
catch-all "אחר" transaction type, which the API exposes as `SecurityTransactionType.OTHER`.
