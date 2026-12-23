---
'@accounter/server': minor
---

Stores the market prices of securities scraped from Bank Hapoalim, by owner, security and date, in
the new `poalim_security_prices` table. `uploadPoalimSecurityPrices` (scraper role) upserts them in
one transaction: a history close overwrites a last known price for the same date, never the other
way round, and a price sent again unchanged has its `fetched_at` re-stamped. A history close that
differs from the stored one is never written: the bank rewrote the security's history, so the upload
records a restatement in the new `poalim_security_price_restatements` table and reports every open
restatement of the business in `pendingRestatements`. Each stored price records the restatement it
was written under. Once the user approves, `applyPoalimSecurityPriceRestatements` (scraper role)
replaces the security's history with a full one fetched again and closes its open restatements; it
refuses a stale fetch, a history that starts late or stops short of a close stored before the
rewrite, and a security with no open restatement.
`poalimSecurityPriceTargets` (scraper role) lists the securities to fetch prices for, each with the
day to fetch from.
