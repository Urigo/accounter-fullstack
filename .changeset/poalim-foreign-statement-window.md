---
'@accounter/modern-poalim-scraper': patch
'@accounter/scraper-app': patch
---

The Poalim foreign currency statement is requested for at most the last 12 months. The bank serves
nothing older, and a request that reached further back came back empty for every currency, so any
scrape longer than 12 months (including the default "last 12 months", which asks for 13 calendar
months) read no foreign currency transactions at all. A longer run now says which part was not read.
