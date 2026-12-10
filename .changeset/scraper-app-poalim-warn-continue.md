---
'@accounter/scraper-app': patch
---

Poalim: a change in the bank's responses no longer fails the whole scrape. A response whose shape
changed still uploads, and the account's step shows a warning listing every change the scraper
detected. A response the scraper could not read is skipped for that account: its warning says plainly
that it was NOT uploaded and why, the step ends, and the rest of the scrape goes on. Nothing records
how far a scrape got, so the next scrape fetches the skipped range again.

This covers the account list (its warning goes on each account's ILS step; a list with no usable
accounts still fails the scrape), the ILS statement and the foreign statement. The Poalim payload
checks before upload are aligned with the scraper's core schemas.
